import * as THREE from "three"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import { createCaseMaterial, glowFromSkirt } from "./keyboardMaterials"
import { PolyDissolve } from "./polyDissolve"

export const KEYBOARD_MODEL_URL = "/models/keyboard.glb"

// 実機のLEDの色(青色LED)。テーマの色ではなく、写真のキーボードに合わせた物理的な色
const LED_COLOR = new THREE.Color().setRGB(0.12, 0.34, 1, THREE.SRGBColorSpace)
// 消えているLEDの窓。GLB の色(青)のままだと、灯る前から青く見える
const LED_OFF_COLOR = new THREE.Color().setRGB(0.1, 0.11, 0.13, THREE.SRGBColorSpace)
// 隣のキーの下まで、じんわりとにじむ広さ(1u = 19.05mm)
const LED_GLOW_SIZE = 0.075 // m
// 隙間から見える部分はわずかなので、加算の光は1を超える明るさで描く。広げた分だけ抑える
const LED_GLOW_GAIN = 1.2
// スイッチの原点(PCB面)から、プレートに載ったハウジングのつばの上まで。プレートより下に敷くと
// プレートに隠れて見えない
const LED_ABOVE_SWITCH_ORIGIN = 0.006 // m
const LED_RISE_SEC = 0.22
// 写真の白い透過キャップは下から青く透ける。色の付いたキャップは透けにくい
const CAP_GLOW = { white: 0.36, red: 0.05, black: 0.04 } as const
// LEDの光がケースの樹脂に回り込んで、縁がうっすら青く透ける強さ
const CASE_GLOW = 0.18
const MATERIALIZE_SEC = 1.3
// GLB の組み立てアニメーション(8秒)を再生する速さ。GLB を作り直さずに尺を詰める
const ASSEMBLE_SPEED = 1.1
const DISSOLVE_SEC = 0.9
const HANDOFF_SEC = 1.3
// 横の作業台から両手まで飛ぶ間に持ち上げる高さ
const HANDOFF_ARC = 0.12 // m
// 持ち上げたとき、キー面を真正面より少し上へ向ける(カメラは目線より少し上から見下ろす)
const HOLD_TILT = THREE.MathUtils.degToRad(74)
// 左右を「ハの字」に少し開き、両手で差し出している形にする
const HOLD_SPLAY = THREE.MathUtils.degToRad(9)
// 手首のボーンは手のひらより腕側にある。板の縁が手のひらに収まるよう内側・前へずらす
const PALM_INSET = 0.045
const PALM_FORWARD = 0.045
const PALM_UP = 0.015
const LEGEND_CELL = 128
const LEGEND_COLS = 8

export type KeyboardState = "unloaded" | "hidden" | "assembling" | "assembled" | "handoff" | "held" | "dissolving"

type Side = "L" | "R"

interface Half {
  side: Side
  node: THREE.Object3D
  /** 半分の原点から見た持ち手の位置 */
  grip: THREE.Vector3
  restPos: THREE.Vector3
  restQuat: THREE.Quaternion
  fromPos: THREE.Vector3
  fromQuat: THREE.Quaternion
}

interface Led {
  glow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  /** 真上のキーキャップ。透過樹脂の内側から光って見えるよう、自己発光で青みを足す */
  cap: THREE.MeshStandardMaterial | null
  capGlow: number
  /** スイッチ前面のLEDの窓 */
  lens: THREE.MeshStandardMaterial | null
  lensIntensity: number
  lensColor: THREE.Color
  /** キャップがはまる時刻。LEDはスイッチではなくキャップがはまった瞬間に灯す */
  seat: number
}

interface KeyExtras {
  side?: Side
  legend?: string
  cap?: "white" | "red" | "black"
  seat?: number
}

export interface HeldHands {
  /** アバターの左手(画面に向かって右)。キーボードの右半分を持つ */
  left: THREE.Vector3
  right: THREE.Vector3
  /** アバターの向き(rad) */
  yaw: number
}

function smooth(t: number) {
  const x = Math.min(Math.max(t, 0), 1)
  return x * x * (3 - 2 * x)
}

/**
 * シェーダプログラムが同じになるマテリアルをまとめるためのおおよそのキー。キーキャップの刻印用の
 * 複製(46個)などは同じプログラムを使うので、1つコンパイルすれば残りはキャッシュに当たる
 */
function programKey(material: THREE.Material): string {
  const m = material as THREE.MeshStandardMaterial
  return [
    m.type,
    m.customProgramCacheKey(),
    !!m.map,
    !!m.emissiveMap,
    !!m.envMap,
    m.transparent,
    m.side,
    m.vertexColors,
    m.alphaTest > 0,
  ].join("|")
}

function createGlowTexture(): THREE.CanvasTexture {
  const size = 64
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d")!
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, "rgba(255,255,255,1)")
  gradient.addColorStop(0.2, "rgba(255,255,255,0.55)")
  gradient.addColorStop(0.5, "rgba(255,255,255,0.16)")
  gradient.addColorStop(1, "rgba(255,255,255,0)")
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)
  return new THREE.CanvasTexture(canvas)
}

/**
 * 自作キーボード(Blenderで組み立てアニメーションを付けたGLB)。組み立て・LED・両手への
 * 受け渡し・ポリゴン分解を受け持つ。アバターの演技とカメラは Director が決める
 */
export class KeyboardShowcase {
  /** 組み立てる場所(宙に浮いた作業台)。両手で持っている間もこの座標系のまま動かす */
  readonly group = new THREE.Group()
  state: KeyboardState = "unloaded"

  private model: THREE.Object3D | null = null
  private mixer: THREE.AnimationMixer | null = null
  private action: THREE.AnimationAction | null = null
  private dissolve: PolyDissolve | null = null
  private readonly halves: Half[] = []
  private readonly leds: Led[] = []
  private caseMaterial: THREE.MeshPhysicalMaterial | null = null
  private readonly disposables: Array<{ dispose(): void }> = []
  private loading: Promise<void> | null = null
  private duration = 0
  /** 組み立てクリップの再生位置(秒) */
  private time = 0
  private materialize = 1
  private dissolveT = 0
  private handoffT = 0
  /** 両手で持つ状態で入ってきた(2回目以降の訪問) */
  private readonly tmpPos = new THREE.Vector3()
  private readonly tmpQuat = new THREE.Quaternion()
  private readonly tmpQuat2 = new THREE.Quaternion()
  private readonly tmpMat = new THREE.Matrix4()
  private readonly tmpInv = new THREE.Matrix4()
  private readonly tmpScale = new THREE.Vector3()
  private readonly xAxis = new THREE.Vector3(1, 0, 0)
  private readonly yAxis = new THREE.Vector3(0, 1, 0)

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    this.group.visible = false
  }

  get loaded() {
    return this.model !== null
  }

  /** 組み立ての進み具合(0〜1) */
  /** 作業台から両手へ渡る進み具合(0〜1、イージング済み) */
  get handoffProgress() {
    if (this.state === "held") return 1
    return this.state === "handoff" ? smooth(this.handoffT) : 0
  }

  get progress() {
    return this.duration > 0 ? Math.min(this.time / this.duration, 1) : 0
  }

  load(): Promise<void> {
    if (!this.loading) {
      this.loading = this.loadModel().catch((error: unknown) => {
        console.info(`[stage] ${KEYBOARD_MODEL_URL} を読み込めませんでした。`, error)
      })
    }
    return this.loading
  }

  private async loadModel() {
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    const gltf = await loader.loadAsync(KEYBOARD_MODEL_URL)
    const model = gltf.scene

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    const envMap = pmrem.fromScene(room, 0.04).texture
    room.dispose()
    pmrem.dispose()
    this.disposables.push(envMap)

    const materials = new Map<string, THREE.MeshStandardMaterial>()
    model.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.frustumCulled = false
      const source = mesh.material as THREE.MeshStandardMaterial
      if (source.name === "kb_shell") {
        if (!this.caseMaterial) {
          this.caseMaterial = createCaseMaterial(source, LED_COLOR)
          this.disposables.push(source)
        }
        mesh.material = this.caseMaterial
      }
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const standard = material as THREE.MeshStandardMaterial
        if (!standard.isMeshStandardMaterial) continue
        // 透過(transmission)は画面全体をもう一度描くため、半透明のアルファで代用する
        const physical = standard as THREE.MeshPhysicalMaterial
        if (physical.isMeshPhysicalMaterial && physical.transmission > 0) {
          physical.transmission = 0
          physical.transparent = true
          physical.opacity = Math.min(physical.opacity, 0.72)
          physical.depthWrite = false
        }
        standard.envMap = envMap
        // 透明なケースは映り込みで樹脂の艶を見せる
        standard.envMapIntensity = standard === this.caseMaterial ? 0.8 : 0.6
        materials.set(standard.name, standard)
      }
    })

    for (const side of ["L", "R"] as const) {
      const node = model.getObjectByName(`KB_${side}`)
      if (!node) continue
      const grip = node.getObjectByName(`${side}_grip`)?.position.clone() ?? new THREE.Vector3()
      this.halves.push({
        side,
        node,
        grip,
        restPos: node.position.clone(),
        restQuat: node.quaternion.clone(),
        fromPos: new THREE.Vector3(),
        fromQuat: new THREE.Quaternion(),
      })
    }

    const clip = gltf.animations.find((a) => a.name === "assemble") ?? gltf.animations[0]
    if (clip) {
      this.mixer = new THREE.AnimationMixer(model)
      this.action = this.mixer.clipAction(clip)
      this.action.setLoop(THREE.LoopOnce, 1)
      this.action.clampWhenFinished = true
      this.action.play()
      this.duration = clip.duration
    }

    this.applyLegends(model, materials)
    this.group.add(model)
    // 分解の順番は組み上がった形で決める。上(キーキャップ)から崩れ、現れる時は下から積み上がる。
    // LEDの光は分解に含めず、別に薄くする
    this.seek(this.duration)
    const lenses = this.separateLedLenses(model)
    this.dissolve = new PolyDissolve(model, {
      axis: new THREE.Vector3(0, -1, 0),
    })
    this.dissolve.setProgress(1)
    this.createLeds(model, lenses)
    await this.precompile()
    this.seek(0)
    this.model = model
    this.state = "hidden"
  }

  /**
   * 着いた瞬間に分解中と元の姿のシェーダを同期でコンパイルすると、並列コンパイルの無い環境では
   * 2秒以上止まる(幕が上がりきらない・スクロールが固まる)。読み終えた時点で、メッシュ1つずつ
   * 間にブラウザへ制御を返しながらコンパイルしておく
   */
  private async precompile() {
    const dissolve = this.dissolve
    if (!dissolve) return
    const meshes: THREE.Mesh[] = []
    this.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh)
    })
    // compile はマテリアルを traverse で集める(親の visible を見ない)ので、隠したまま行える。
    // 見せると、組み上がった姿が作業台に一瞬映る
    for (const p of [1, 0]) {
      dissolve.setProgress(p)
      const seen = new Set<string>()
      for (const mesh of meshes) {
        const key = programKey(mesh.material as THREE.Material)
        if (seen.has(key)) continue
        seen.add(key)
        await this.renderer.compileAsync(mesh, this.camera, this.scene)
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    dissolve.setProgress(1)
  }

  /** キーキャップの刻印。テクスチャはキャップの色ごと描き、側面は地の色を拾わせる */
  private applyLegends(model: THREE.Object3D, materials: Map<string, THREE.MeshStandardMaterial>) {
    const keys: Array<{ mesh: THREE.Mesh; extras: KeyExtras }> = []
    model.traverse((obj) => {
      if (!/^[LR]_Key_\d+$/.test(obj.name)) return
      const extras = obj.userData as KeyExtras
      obj.traverse((child) => {
        const mesh = child as THREE.Mesh
        if (mesh.isMesh) keys.push({ mesh, extras })
      })
    })
    if (keys.length === 0) return

    const rows = Math.ceil(keys.length / LEGEND_COLS)
    const canvas = document.createElement("canvas")
    canvas.width = LEGEND_COLS * LEGEND_CELL
    canvas.height = rows * LEGEND_CELL
    const ctx = canvas.getContext("2d")!
    const capColor = (cap: KeyExtras["cap"]) =>
      materials.get(`kb_cap_${cap ?? "white"}`)?.color ?? new THREE.Color(1, 1, 1)
    const ink = { dark: capColor("black"), light: capColor("white") }
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"

    const atlas = new THREE.CanvasTexture(canvas)
    atlas.colorSpace = THREE.SRGBColorSpace
    atlas.flipY = false
    // キャップは画面上で小さいので、ミップマップだと隣のセル(別の色のキャップ)と混ざって色がにじむ
    atlas.generateMipmaps = false
    atlas.minFilter = THREE.LinearFilter
    this.disposables.push(atlas)

    keys.forEach(({ mesh, extras }, i) => {
      const col = i % LEGEND_COLS
      const row = Math.floor(i / LEGEND_COLS)
      const x = col * LEGEND_CELL
      const y = row * LEGEND_CELL
      ctx.fillStyle = capColor(extras.cap).getStyle()
      ctx.fillRect(x, y, LEGEND_CELL, LEGEND_CELL)
      const legend = extras.legend ?? ""
      if (legend) {
        ctx.fillStyle = (extras.cap === "white" || !extras.cap ? ink.dark : ink.light).getStyle()
        const chars = [...legend]
        if (chars.length === 2) {
          // 記号キーは写真の刻印と同じく、シフト側を上・素の記号を下に積む
          ctx.font = `500 ${LEGEND_CELL * 0.26}px system-ui, sans-serif`
          ctx.fillText(chars[1], x + LEGEND_CELL / 2, y + LEGEND_CELL * 0.36)
          ctx.fillText(chars[0], x + LEGEND_CELL / 2, y + LEGEND_CELL * 0.64)
        } else {
          const size = chars.length > 2 ? 0.24 : 0.34
          ctx.font = `500 ${LEGEND_CELL * size}px system-ui, sans-serif`
          ctx.fillText(legend, x + LEGEND_CELL / 2, y + LEGEND_CELL / 2)
        }
      }

      const base = mesh.material as THREE.MeshStandardMaterial
      const material = base.clone()
      material.color.set(1, 1, 1)
      const map = atlas.clone()
      map.repeat.set(1 / LEGEND_COLS, 1 / rows)
      map.offset.set(col / LEGEND_COLS, row / rows)
      material.map = map
      mesh.material = material
      this.disposables.push(material, map)
    })
    atlas.needsUpdate = true
  }

  /** キーの間から漏れる青い光。スイッチが組み上がった位置(クリップの終端)の下に置く */
  /**
   * LEDの窓(kb_led)は全スイッチで1つのマテリアルを共有し、最初から光っている。キーごとに
   * 灯すため複製する。分解は作った時点のマテリアルを覚えるので、それより前に差し替える
   */
  private separateLedLenses(model: THREE.Object3D) {
    const lenses = new Map<string, { material: THREE.MeshStandardMaterial; intensity: number; color: THREE.Color }>()
    model.traverse((obj) => {
      if (!/^[LR]_Switch_\d+$/.test(obj.name)) return
      obj.traverse((child) => {
        const mesh = child as THREE.Mesh
        if (!mesh.isMesh) return
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        const index = materials.findIndex((m) => m.name === "kb_led")
        if (index < 0) return
        const base = materials[index] as THREE.MeshStandardMaterial
        const material = base.clone()
        material.emissiveIntensity = 0
        material.color.copy(LED_OFF_COLOR)
        if (Array.isArray(mesh.material)) mesh.material[index] = material
        else mesh.material = material
        lenses.set(obj.name, { material, intensity: base.emissiveIntensity, color: base.color.clone() })
        this.disposables.push(material)
      })
    })
    return lenses
  }

  private createLeds(
    model: THREE.Object3D,
    lenses: Map<string, { material: THREE.MeshStandardMaterial; intensity: number; color: THREE.Color }>,
  ) {
    if (!this.mixer || !this.action) return
    this.seek(this.duration)
    model.updateMatrixWorld(true)
    const texture = createGlowTexture()
    const geometry = new THREE.PlaneGeometry(LED_GLOW_SIZE, LED_GLOW_SIZE)
    geometry.rotateX(-Math.PI / 2)
    this.disposables.push(texture, geometry)
    for (const half of this.halves) {
      this.tmpInv.copy(half.node.matrixWorld).invert()
      half.node.traverse((obj) => {
        if (!/^[LR]_Switch_\d+$/.test(obj.name)) return
        const material = new THREE.MeshBasicMaterial({
          map: texture,
          color: LED_COLOR.clone().multiplyScalar(LED_GLOW_GAIN),
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
        const glow = new THREE.Mesh(geometry, material)
        glow.position.setFromMatrixPosition(obj.matrixWorld).applyMatrix4(this.tmpInv)
        glow.position.y += LED_ABOVE_SWITCH_ORIGIN
        glow.renderOrder = 2
        half.node.add(glow)
        const key = model.getObjectByName(obj.name.replace("_Switch_", "_Key_"))
        let cap: THREE.MeshStandardMaterial | null = null
        key?.traverse((child) => {
          const mesh = child as THREE.Mesh
          if (mesh.isMesh && !cap) cap = mesh.material as THREE.MeshStandardMaterial
        })
        const keyExtras = key?.userData as KeyExtras | undefined
        if (cap) {
          ;(cap as THREE.MeshStandardMaterial).emissive.copy(LED_COLOR)
          glowFromSkirt(cap)
        }
        const lens = lenses.get(obj.name)
        this.leds.push({
          glow,
          cap,
          capGlow: CAP_GLOW[keyExtras?.cap ?? "white"],
          lens: lens?.material ?? null,
          lensIntensity: lens?.intensity ?? 0,
          lensColor: lens?.color ?? LED_COLOR,
          seat: Number(keyExtras?.seat ?? this.duration),
        })
        this.disposables.push(material)
      })
    }
  }

  private seek(time: number) {
    if (!this.mixer || !this.action) return
    this.time = Math.min(Math.max(time, 0), this.duration)
    this.action.time = this.time
    this.mixer.update(0)
  }

  /** 組み立てる場所。持っていない間は、組み上がったキーボードもここに置く */
  place(position: THREE.Vector3, yaw: number) {
    this.group.position.copy(position)
    this.group.quaternion.setFromAxisAngle(this.yAxis, yaw)
  }

  /** 立ち位置に着いた。何度目でも組み立てから見せる */
  enter() {
    if (!this.model) return
    this.group.visible = true
    this.dissolveT = 0
    this.materialize = 1
    this.resetHalves()
    this.seek(0)
    this.state = "assembling"
  }

  /** 両手へ受け渡しを始める */
  grab() {
    if (this.state !== "assembled") return
    for (const half of this.halves) {
      half.fromPos.copy(half.node.position)
      half.fromQuat.copy(half.node.quaternion)
    }
    this.handoffT = 0
    this.state = "handoff"
  }

  /** 立ち位置を離れる。今の形のままポリゴンに分解して消す */
  leave() {
    if (this.state === "unloaded" || this.state === "hidden" || this.state === "dissolving") return
    this.state = "dissolving"
    this.dissolveT = this.materialize
  }

  /** 組み上がったか(2回目以降は手に持った姿で出すため、Director が覚えておく) */
  get completed() {
    return this.state === "assembled" || this.state === "handoff" || this.state === "held"
  }

  update(delta: number, elapsed: number, hands: HeldHands | null) {
    if (!this.model) return

    switch (this.state) {
      case "assembling":
        this.seek(this.time + delta * ASSEMBLE_SPEED)
        if (this.time >= this.duration) this.state = "assembled"
        break
      case "handoff":
        this.handoffT = Math.min(this.handoffT + delta / HANDOFF_SEC, 1)
        if (this.handoffT >= 1) this.state = "held"
        break
      case "dissolving":
        this.dissolveT = Math.min(this.dissolveT + delta / DISSOLVE_SEC, 1)
        if (this.dissolveT >= 1) {
          this.state = "hidden"
          this.group.visible = false
        }
        break
    }

    if (
      this.state === "assembling" ||
      this.state === "held" ||
      this.state === "handoff" ||
      this.state === "assembled"
    ) {
      this.materialize = Math.max(this.materialize - delta / MATERIALIZE_SEC, 0)
    }
    this.dissolve?.setProgress(this.state === "dissolving" ? smooth(this.dissolveT) : smooth(this.materialize))

    if ((this.state === "handoff" || this.state === "held") && hands) this.followHands(hands)

    this.updateLeds(elapsed)
  }

  private updateLeds(elapsed: number) {
    const fade = this.state === "dissolving" ? 1 - smooth(this.dissolveT) : 1 - smooth(this.materialize)
    // 写真のLEDのように、灯った後もごくわずかに明滅させて「通電している」感じを出す
    const breathe = 0.88 + Math.sin(elapsed * 1.7) * 0.06
    let lit = 0
    for (const led of this.leds) {
      const on = this.state !== "assembling" ? 1 : smooth((this.time - led.seat) / LED_RISE_SEC)
      lit += on
      led.glow.material.opacity = on * fade * breathe
      led.glow.visible = led.glow.material.opacity > 0.001
      if (led.cap) led.cap.emissiveIntensity = led.capGlow * on * breathe
      if (led.lens) {
        led.lens.emissiveIntensity = led.lensIntensity * on
        led.lens.color.lerpColors(LED_OFF_COLOR, led.lensColor, on)
      }
    }
    if (this.caseMaterial) {
      this.caseMaterial.emissive.copy(LED_COLOR)
      this.caseMaterial.emissiveIntensity = (CASE_GLOW * fade * breathe * lit) / Math.max(this.leds.length, 1)
    }
  }

  private resetHalves() {
    for (const half of this.halves) {
      half.node.position.copy(half.restPos)
      half.node.quaternion.copy(half.restQuat)
    }
  }

  /** 板の縁が手のひらに収まる位置へ動かす。受け渡し中は元の位置から補間する */
  private followHands(hands: HeldHands) {
    const k = this.state === "held" ? 1 : smooth(this.handoffT)
    this.group.updateMatrixWorld(true)
    for (const half of this.halves) {
      if (half.node.parent) this.tmpInv.copy(half.node.parent.matrixWorld).invert()
      else this.tmpInv.identity()
      // キーボードの左半分は、こちらを向いたアバターの右手側に来る
      const hand = half.side === "L" ? hands.right : hands.left
      const outward = half.side === "L" ? -1 : 1
      this.tmpQuat
        .setFromAxisAngle(this.yAxis, hands.yaw - outward * HOLD_SPLAY)
        .multiply(this.tmpQuat2.setFromAxisAngle(this.xAxis, HOLD_TILT))
      this.tmpPos
        .set(-outward * PALM_INSET, PALM_UP, PALM_FORWARD)
        .applyAxisAngle(this.yAxis, hands.yaw)
        .add(hand)
        .sub(this.tmpScale.copy(half.grip).applyQuaternion(this.tmpQuat))
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale.set(1, 1, 1)).premultiply(this.tmpInv)
      this.tmpMat.decompose(this.tmpPos, this.tmpQuat, this.tmpScale)
      half.node.position.lerpVectors(half.fromPos, this.tmpPos, k)
      // 直線で寄せると「ずれた」ように見えるので、少し持ち上げる弧を描かせる
      if (this.state === "handoff") half.node.position.y += Math.sin(Math.PI * k) * HANDOFF_ARC
      half.node.quaternion.slerpQuaternions(half.fromQuat, this.tmpQuat, k)
    }
  }

  /** 持っている間の中心(ワールド)。視線やカメラの注視点に使う */
  center(target: THREE.Vector3): THREE.Vector3 {
    if (this.halves.length === 2 && (this.state === "held" || this.state === "handoff")) {
      this.halves[0].node.getWorldPosition(target)
      return target.add(this.halves[1].node.getWorldPosition(this.tmpPos)).multiplyScalar(0.5)
    }
    return target.copy(this.group.position)
  }

  setColors(edge: THREE.Color, glow: THREE.Color) {
    this.dissolve?.setColors(edge, glow)
  }

  dispose() {
    this.dissolve?.dispose()
    this.mixer?.stopAllAction()
    this.model?.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.geometry.dispose()
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose()
    })
    for (const d of this.disposables) d.dispose()
  }
}
