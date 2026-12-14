// 失敗時は reject する(ログは出さない)。フォールバック表示への切替判断は呼び出し側が持つ
import * as THREE from "three"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { VRMLoaderPlugin } from "@pixiv/three-vrm"
import { VRMAnimationLoaderPlugin } from "@pixiv/three-vrm-animation"
import { AVATAR_MODEL_URL, INTRO_CLIPS } from "@/components/vrm/vrmAssets"
import type { StageHandle, StageOptions } from "../types"
import { AvatarRig } from "./avatarRig"
import { CameraRig } from "./cameraRig"
import { CAMERA_SPOTS, Director, STAGE_DISTRICTS, STAGE_PATH, STAGE_PROPS } from "./director"
import { whenIdleAfter } from "./idle"
import { World, readPalette } from "./world"

// 全画面のcanvasのため、DPR 2 だとモバイルで描画負荷が4倍になる
const MAX_PIXEL_RATIO = 1.5
// タブ非表示からの復帰で delta が跳ねて演技が飛ぶのを防ぐ
const MAX_DELTA_SEC = 0.1
const AMBIENT_INTENSITY = 0.75
const KEY_INTENSITY = 0.95
// イントロの後、幕が上がりきってから背景のパネルを用意する(図柄の描画とシェーダの準備が重い)
const PANELS_DELAY_MS = 1200
// 画面が小さい・コアが少ない端末では、背景のパネルを減らして図柄も小さく描く
const SMALL_SCREEN_PX = 768
const FEW_CORES = 4

// モデル取得が進捗の大半を占める。残りはパースと演技クリップの読込
const MODEL_PROGRESS_SHARE = 0.88
const WORLD_MODEL_URL = "/models/world.glb"

export async function createStage({
  canvas,
  mode,
  intro,
  modelBytes,
  inputs,
  curtain,
  onReady,
  onIntroDone,
}: StageOptions): Promise<StageHandle> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO))
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace

  const scene = new THREE.Scene()
  const ambient = new THREE.AmbientLight(0xffffff, AMBIENT_INTENSITY)
  scene.add(ambient)
  const key = new THREE.DirectionalLight(0xffffff, KEY_INTENSITY)
  key.position.set(0.8, 2.2, 1.6)
  scene.add(key)

  // .vrm と .vrma で別ローダーを作らない: 互いに相手側のglTF拡張を持たないだけなので共存できる
  const loader = new GLTFLoader()
  loader.register((parser) => new VRMLoaderPlugin(parser))
  loader.register((parser) => new VRMAnimationLoaderPlugin(parser))

  const world = new World({
    districts: STAGE_DISTRICTS,
    corridor: STAGE_PATH,
    avoidCameras: CAMERA_SPOTS,
    avoidProps: STAGE_PROPS,
    still: mode === "still",
  })
  // 台座・通路はアバターと並行して幕の裏で読む。読めなくても平らな床のまま続ける
  const relief = world.loadRelief(WORLD_MODEL_URL).catch(() => undefined)

  let avatar: AvatarRig
  try {
    avatar = await AvatarRig.load(loader, AVATAR_MODEL_URL, (bytes) => {
      curtain?.setProgress(Math.min(bytes / modelBytes, 1) * MODEL_PROGRESS_SHARE)
    })
    scene.add(avatar.root)
    if (mode === "live") await avatar.ensureClips(INTRO_CLIPS)
    curtain?.setProgress(1)
  } catch (error) {
    world.dispose()
    renderer.dispose()
    throw error
  }

  const rig = new CameraRig()
  scene.add(rig.camera)
  scene.add(world.group)
  await relief
  // どの区画が起動したかを DOM から読めるようにする(E2E は本番ビルドで動かすため dev フックが無い)
  const publishBoot = () => {
    canvas.dataset.boot = world.bootedIds.join(" ")
  }
  publishBoot()

  let disposed = false
  function preparePanels() {
    const small =
      Math.min(window.innerWidth, window.innerHeight) < SMALL_SCREEN_PX ||
      (navigator.hardwareConcurrency || FEW_CORES + 1) <= FEW_CORES
    void whenIdleAfter(PANELS_DELAY_MS)
      .then(() => (disposed ? undefined : world.addPanels(renderer, rig.camera, scene, small)))
      .then(() => {
        if (!disposed && mode === "still") step(0)
      })
  }

  const viewport = { width: 1, height: 1 }
  function applySize() {
    viewport.width = canvas.clientWidth || window.innerWidth
    viewport.height = canvas.clientHeight || window.innerHeight
    renderer.setSize(viewport.width, viewport.height, false)
    rig.setAspect(viewport.width / viewport.height)
  }
  applySize()

  let visible = true
  function setVisible(next: boolean) {
    if (next === visible) return
    visible = next
    canvas.style.opacity = next ? "1" : "0"
  }

  const director = new Director(
    {
      avatar,
      rig,
      inputs,
      curtain,
      viewport,
      setVisible,
      onIntroDone: () => {
        onIntroDone()
        preparePanels()
      },
      scene,
      renderer,
      still: mode === "still",
    },
    // 読込中にスクロール等で幕が自分から上がっていたら、イントロは演じない
    mode === "live" && curtain?.isWaiting() ? intro : "none",
  )

  if (director.isIntro) {
    // 幕の下で既に立っている必要があるため、canvasのフェードインを待たずに表示する
    canvas.style.transition = "none"
    canvas.style.opacity = "1"
    window.setTimeout(() => {
      canvas.style.transition = ""
    }, 1000)
  }

  function applyPalette() {
    const palette = readPalette()
    world.setPalette(palette)
    director.setAccent(palette.accent, palette.accent2)
    director.setWarpColors(palette.glow, palette.glow.clone().lerp(palette.ink, 0.65))
  }
  applyPalette()
  const themeObserver = new MutationObserver(applyPalette)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-world"] })

  let elapsed = 0
  let lastTime = performance.now()
  let frameId = 0
  let timeScale = 1

  function step(delta: number, render = true) {
    elapsed += delta
    if (mode === "live") {
      director.update(delta, elapsed)
      avatar.update(delta)
      director.lateUpdate(delta, elapsed)
      rig.update(delta)
    } else {
      // reduced-motion: 演技もカメラの追従もしない。スロットの位置にだけ合わせ続ける
      director.update(0, elapsed)
      director.lateUpdate(0, elapsed)
      rig.snap()
      rig.apply()
      avatar.vrm.update(0)
    }
    if (world.observe(elapsed, director.focus)) publishBoot()
    const warp = director.warpStage ?? ""
    if (canvas.dataset.warp !== warp) canvas.dataset.warp = warp
    // 隠している間(スロットの無いセクション)も演出の進行は止めない。次のセクションの
    // 判定と移動はここで行うため
    if (!visible && delta > 0) return
    world.update(mode === "live" ? elapsed : 0, delta, director.focus, rig.camera, director.presence)
    const light = world.lightLevel(director.focus)
    ambient.intensity = AMBIENT_INTENSITY * light
    key.intensity = KEY_INTENSITY * light
    if (render) renderer.render(scene, rig.camera)
  }

  function tick(now: number) {
    frameId = requestAnimationFrame(tick)
    // rAF のタイムスタンプはフレーム開始時刻のため、直前に取った performance.now() より
    // 前になることがある。負の delta はワンショットを「先頭で終了」させてしまう
    const delta = Math.min(Math.max((now - lastTime) / 1000, 0), MAX_DELTA_SEC) * timeScale
    lastTime = now
    step(delta)
  }

  let preloadFrame = 0
  function onScroll() {
    if (preloadFrame !== 0) return
    preloadFrame = requestAnimationFrame(() => {
      preloadFrame = 0
      director.preloadNear()
      if (mode === "still") step(0)
    })
  }

  function handlePointerMove(event: PointerEvent) {
    avatar.pointer.set((event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1)
  }

  const resizeObserver = new ResizeObserver(() => {
    applySize()
    step(0)
  })
  resizeObserver.observe(canvas)
  window.addEventListener("scroll", onScroll, { passive: true })
  director.preloadNear()

  step(0)
  if (mode === "live") {
    window.addEventListener("pointermove", handlePointerMove, { passive: true })
    frameId = requestAnimationFrame(tick)
  }
  onReady()

  if (process.env.NODE_ENV !== "production") {
    // 開発時の検証用: 遅いGPUでもタイミングを決め打ちしてスクリーンショットやボーン値を取れるようにする
    ;(window as unknown as { __stage?: unknown }).__stage = {
      avatar,
      rig,
      director,
      world,
      pause: () => {
        cancelAnimationFrame(frameId)
        frameId = 0
      },
      resume: () => {
        if (frameId === 0) {
          lastTime = performance.now()
          frameId = requestAnimationFrame(tick)
        }
      },
      advance: (seconds: number, fps = 30) => {
        for (let t = 0; t < seconds; t += 1 / fps) step(1 / fps, false)
        step(0)
      },
      setTimeScale: (value: number) => {
        timeScale = value
      },
    }
  }

  return {
    skipIntro: () => director.skipIntro(),
    dispose: () => {
      if (disposed) return
      disposed = true
      cancelAnimationFrame(frameId)
      cancelAnimationFrame(preloadFrame)
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("scroll", onScroll)
      resizeObserver.disconnect()
      themeObserver.disconnect()
      director.dispose()
      world.dispose()
      scene.remove(avatar.root)
      avatar.dispose()
      renderer.dispose()
    },
  }
}
