import * as THREE from "three"
import { HoloPanels, type HoloDistrict } from "./holoPanels"
import { RING_CENTER, RING_RADIUS, RING_STEP, RING_STOPS } from "./ring"

export interface WorldPalette {
  accent: THREE.Color
  accent2: THREE.Color
  ink: THREE.Color
  bg: THREE.Color
  /** PCの中の世界の虚空(床の下・地平線より上の奥) */
  void: THREE.Color
  /** 起動した区画が増えるほど明るくなる地平線の光 */
  horizon: THREE.Color
  /** 起動した区画の床・通路・パネルの光 */
  glow: THREE.Color
  /** 起動前(待機中)の床の線 */
  standby: THREE.Color
  isDark: boolean
}

export function readPalette(): WorldPalette {
  const style = getComputedStyle(document.documentElement)
  const color = (name: string, fallback: string) => new THREE.Color((style.getPropertyValue(name) || fallback).trim())
  return {
    accent: color("--accent", "#39c5bb"),
    accent2: color("--accent-2", "#e12885"),
    ink: color("--ink", "#e4eceb"),
    bg: color("--bg", "#0c1214"),
    void: color("--world-void", "#03070f"),
    horizon: color("--world-horizon", "#1f7fe0"),
    glow: color("--world-glow", "#5cc8ff"),
    standby: color("--world-standby", "#1b3350"),
    isDark: document.documentElement.dataset.world !== "daily",
  }
}

/** 起動する区画(立ち位置)。id は E2E が起動状態を読むための名前 */
export interface WorldDistrict extends HoloDistrict {
  id: string
}

const FLOOR_SIZE = 80
// 台座と通路の天面(高さ 0)から、下の床までの深さ。assets/world/build_world.py の FLOOR_DEPTH と合わせる
const RELIEF_DEPTH = 0.13 // m
// 重なった台座・通路の天面が同じ高さでちらつかないよう、1つずつずらす量
const RELIEF_STACK = 0.0015 // m
// 台座の外周の半径。assets/world/build_world.py の PAD_PROFILE と合わせる
const PAD_OUTER_RADIUS = 1.75 // m
// 通路の1区間(隣り合う立ち位置の間)の、円周に沿った長さ
const ARC_LENGTH = RING_STEP * RING_RADIUS
// 輪が閉じる時に、入口へ戻る区間を点けていく速さ(m/s)
const CLOSING_SPEED = 6
const FLOOR_OPACITY = 0.75
// シェーダの配列の大きさ(立ち位置の数・通路の区間の数)に合わせる
const DISTRICTS = 5
const NOT_BOOTED = 1e6
// アバターがここまで近づくと、その区画が起動する
const BOOT_RADIUS = 1.4 // m
// 通路は、アバターの足元からこの距離だけ先まで明かりを点ける
const CORRIDOR_LEAD = 1.3 // m
const CORRIDOR_HALF_WIDTH = 0.62 // m
const BACKDROP_RADIUS = 50
// 起動した区画が増えるほど、地平線の光が強くなる(システムが起きていく)
const HORIZON_MIN = 0.04
// アバターのいない区画のパネルの明るさ(いる区画は 1)
const NEAR_FLOOR = 0.3
// 起動した瞬間に地平線の帯へ足す明るさと、その長さ
const BOOT_FLASH = 0.55
const BOOT_FLASH_SEC = 1.6
// 区画の外を歩いている間のアバターの明るさ。区画の中では 1
const DIM_LIGHT = 0.74

const floorVertex = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

// 床の模様。平らな床と、台座・通路の天面とで同じ模様を描く(どちらも世界の xz だけで決まる)。
// 起動前の区画は待機色で薄く、起動した区画は中心から光が広がって明るく点いたままになる。
// 通路はアバター(ワープ中は光の粒)が通ったところから点く
const floorPattern = /* glsl */ `
  uniform vec3 uStandby;
  uniform vec3 uGlow;
  uniform vec3 uFocus;
  uniform float uTime;
  uniform vec3 uStations[${DISTRICTS}];
  uniform float uBoot[${DISTRICTS}];
  uniform vec3 uRingCenter;
  uniform vec3 uStops[${RING_STOPS}];
  uniform vec2 uLit[${RING_STOPS}];
  varying vec3 vWorld;

  float gridLine(vec2 p, float cell, float width) {
    vec2 g = abs(fract(p / cell - 0.5) - 0.5) / fwidth(p / cell);
    return 1.0 - min(min(g.x, g.y) / width, 1.0);
  }

  // 距離(m)の帯。fwidth はループの分岐の中では使えないので、画素の幅 px は先に求めて渡す
  float band(float x, float halfWidth, float px) {
    return 1.0 - smoothstep(halfWidth, halfWidth + px * 1.5, abs(x));
  }

  // x: 点いた明るさ、y: 待機色の明るさ、z: 起動した範囲の中か(0〜1。溝を光らせるのに使う)
  vec3 floorLight(vec2 p) {
    float px = length(fwidth(p));
    float grid = max(gridLine(p, 0.5, 1.0) * 0.35, gridLine(p, 2.0, 1.4));
    float far = exp(-distance(p, uFocus.xz) * 0.09);
    float breathe = 0.75 + 0.25 * sin(uTime * 1.3);

    float lit = 0.0;
    // 光の輪はアバターからの距離で薄めない
    float wave = 0.0;
    float area = 0.0;
    float standby = grid * 0.07;
    for (int i = 0; i < ${DISTRICTS}; i++) {
      vec2 c = uStations[i].xz;
      float d = distance(p, c);
      // 光の広がりより遠い画素は、この区画の影響を受けない。モバイルの負荷を抑えるため先に抜ける
      if (d > 11.0) continue;
      float rings = 0.0;
      if (d > 1.0 && d < 1.3) rings = band(d - 1.15, 0.012, px);
      float age = uTime - uBoot[i];
      if (age < 0.0) {
        standby += rings * 0.5 * breathe;
        continue;
      }
      float radius = 9.0 * (1.0 - exp(-age * 1.0));
      float inside = smoothstep(radius, radius - 2.0, d);
      area = max(area, inside * exp(-d * 0.3));
      lit += grid * inside * exp(-d * 0.24) * 1.1;
      lit += rings * smoothstep(0.0, 0.6, age);
      // 起動の瞬間に広がっていく光の輪。立ち位置を撮る構図では床が画面の下端にしか映らないので、
      // アバターの奥の床(地平線の手前)まで届く大きさと明るさにする
      wave += smoothstep(0.8, 0.0, abs(d - radius)) * exp(-age * 0.55) * 0.9;
      lit += exp(-d * 1.6) * smoothstep(0.0, 0.4, age) * 0.28;
    }

    // 通路は円周に沿った輪。区間 j は立ち位置 j から j+1 まで(最後の区間は入口へ戻る)
    vec2 v = p - uRingCenter.xz;
    float t = length(v) - ${RING_RADIUS.toFixed(2)};
    if (abs(t) < ${(CORRIDOR_HALF_WIDTH + 0.2).toFixed(2)}) {
      float theta = atan(v.x, -v.y);
      if (theta < 0.0) theta += 6.2831853;
      int j = min(int(theta / ${RING_STEP.toFixed(6)}), ${RING_STOPS - 1});
      float s = (theta - float(j) * ${RING_STEP.toFixed(6)}) * ${RING_RADIUS.toFixed(2)};
      // 線は台座の上には引かない(台座を貫いて見える)
      float onPad = step(min(distance(p, uStops[j].xz), distance(p, uStops[(j + 1) % ${RING_STOPS}].xz)), ${PAD_OUTER_RADIUS.toFixed(2)});
      float shape = band(abs(t) - ${CORRIDOR_HALF_WIDTH.toFixed(2)}, 0.018, px) * (1.0 - onPad);
      vec2 range = uLit[j];
      float on = smoothstep(range.x - 0.5, range.x, s) * (1.0 - smoothstep(range.y, range.y + 0.5, s));
      lit += shape * on;
      area = max(area, on * 0.8 * step(abs(t), ${CORRIDOR_HALF_WIDTH.toFixed(2)}));
      standby += shape * (1.0 - on) * 0.35 * breathe;
    }

    float focusRing = smoothstep(0.12, 0.0, abs(distance(p, uFocus.xz) - 1.1 - sin(uTime * 0.8) * 0.05)) * 0.3;
    lit += focusRing * exp(-distance(p, uFocus.xz) * 0.5);

    return vec3(min(lit, 1.4) * far + min(wave, 1.0), standby * far, area);
  }
`

// 背景は透明のまま、線だけを描く
const floorFragment = /* glsl */ `
  uniform float uOpacity;
  ${floorPattern}

  void main() {
    vec3 l = floorLight(vWorld.xz);
    float a = l.x + l.y;
    vec3 col = (uGlow * l.x + uStandby * l.y) / max(a, 1e-4);
    gl_FragColor = vec4(col, min(a, 1.0) * uOpacity);
    #include <colorspace_fragment>
  }
`

const reliefVertex = /* glsl */ `
  attribute vec3 color;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying float vGroove;
  void main() {
    // 台座は立ち位置ごとのインスタンス、通路の輪は1つのメッシュ
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix;
    #endif
    vec4 world = m * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormalW = normalize(mat3(m) * normal);
    vGroove = color.r;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

// 台座と通路。暗い面に床と同じ模様を載せ、段の角(面取り)と溝を光らせて厚みを見せる
const reliefFragment = /* glsl */ `
  uniform vec3 uBody;
  uniform vec3 uVoid;
  ${floorPattern}
  varying vec3 vNormalW;
  varying float vGroove;

  void main() {
    #ifdef WALK
      for (int j = 0; j < ${RING_STOPS}; j++) {
        if (distance(vWorld.xz, uStops[j].xz) < ${PAD_OUTER_RADIUS.toFixed(2)}) discard;
      }
    #endif
    vec3 l = floorLight(vWorld.xz);
    vec3 n = normalize(vNormalW);
    float up = max(n.y, 0.0);
    // 天面は明るく、側面は暗く、斜めの面取りは光を拾う
    float bevel = up * (1.0 - up) * 4.0;
    vec3 col = uBody * (0.45 + 0.55 * up);
    col += (uGlow * l.x + uStandby * l.y) * up;
    col += mix(uStandby * 0.5, uGlow, l.z) * bevel * (0.25 + 0.75 * l.z);
    col += mix(uStandby * 0.8, uGlow * 1.4, l.z) * vGroove * (0.35 + 0.65 * l.z);
    // 遠くは虚空に溶かす
    float fog = exp(-distance(vWorld, cameraPosition) * 0.07);
    gl_FragColor = vec4(mix(uVoid, col, fog), 1.0);
    #include <colorspace_fragment>
  }
`

const backdropVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vDir = normalize(world.xyz - cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

// 奥行きのある暗い虚空。地平線のあたりだけ、起動した区画の数に応じて光る
const backdropFragment = /* glsl */ `
  uniform vec3 uVoid;
  uniform vec3 uHorizon;
  uniform float uPower;
  uniform float uFlash;
  varying vec3 vDir;
  void main() {
    float h = vDir.y;
    // 空は黒に近いまま、地平線のすぐ上と床の奥だけを細い帯で光らせる
    float x = h + 0.01;
    float power = uPower + uFlash;
    float glow = exp(-max(x, 0.0) * mix(60.0, 26.0, min(power, 1.0))) * exp(-max(-x, 0.0) * 40.0) * power;
    vec3 col = mix(uVoid, uHorizon, min(glow, 1.0) * 0.6);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`

function createShadowTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d")!
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, "rgba(0,0,0,0.55)")
  gradient.addColorStop(0.5, "rgba(0,0,0,0.25)")
  gradient.addColorStop(1, "rgba(0,0,0,0)")
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)
  return new THREE.CanvasTexture(canvas)
}

export interface WorldOptions {
  districts: WorldDistrict[]
  /** 円周上の立ち位置(入口 → 各区画)。台座を置き、通路の輪の区切りにする */
  stops: THREE.Vector3[]
  avoidCameras: THREE.Vector3[]
  /** 背景の小物を置かない場所(作業台・棚など) */
  avoidProps: THREE.Vector3[]
  /** reduced-motion。最初から全区画が起動した姿で止めておく */
  still: boolean
}

/**
 * PCの中の世界。最初はシャットダウンしていて、アバターが区画に近づくとそこが起動し、
 * 点いた明かりはそのページの間は点いたままになる
 */
export class World {
  readonly group = new THREE.Group()
  private readonly floorMaterial: THREE.ShaderMaterial
  private readonly backdropMaterial: THREE.ShaderMaterial
  private readonly backdrop: THREE.Mesh
  private readonly floor: THREE.Mesh
  private readonly reliefMaterial: THREE.ShaderMaterial
  private readonly walkMaterial: THREE.ShaderMaterial
  private readonly reliefUniforms: Record<string, THREE.IUniform>
  private frameGeometry: THREE.BufferGeometry | null = null
  private readonly shadow: THREE.Mesh
  private readonly disposables: Array<{ dispose(): void }> = []
  private readonly districts: WorldDistrict[]
  private readonly stops: THREE.Vector3[]
  private readonly avoidCameras: THREE.Vector3[]
  private readonly avoidProps: THREE.Vector3[]
  /** 区画ごとの起動時刻(秒)。floor とパネルのシェーダで共有する */
  private readonly boot = { value: new Array<number>(DISTRICTS).fill(NOT_BOOTED) }
  private readonly time = { value: 0 }
  /** 区画ごとの、アバターの近さ(0〜1)。いる区画のパネルだけをはっきり見せ、他の区画のパネルは控えめにする */
  private readonly near = { value: new Array<number>(DISTRICTS).fill(NEAR_FLOOR) }
  /** 通路の区間ごとに、明かりが点いた範囲(区間の始点からの円周に沿った距離 m) */
  private readonly lit: THREE.Vector2[]
  /** 最後の区画が起動して、入口へ戻る区間が点き始めた時刻。輪が閉じて、システムが起ききる */
  private closingAt = NOT_BOOTED
  private power = HORIZON_MIN
  private panels: HoloPanels | null = null
  private palette: WorldPalette | null = null
  private readonly still: boolean

  constructor(options: WorldOptions) {
    this.districts = options.districts
    this.stops = options.stops
    this.avoidCameras = options.avoidCameras
    this.avoidProps = options.avoidProps
    this.still = options.still
    this.lit = Array.from({ length: RING_STOPS }, () => new THREE.Vector2(1, 0))
    if (this.still) {
      this.boot.value.fill(-100)
      for (const range of this.lit) range.set(-1, ARC_LENGTH + 1)
      this.power = 1
    }

    const backdropGeometry = new THREE.SphereGeometry(BACKDROP_RADIUS, 32, 16)
    this.backdropMaterial = new THREE.ShaderMaterial({
      vertexShader: backdropVertex,
      fragmentShader: backdropFragment,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uVoid: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uPower: { value: this.power },
        uFlash: { value: 0 },
      },
    })
    this.backdrop = new THREE.Mesh(backdropGeometry, this.backdropMaterial)
    this.backdrop.renderOrder = -3
    this.backdrop.frustumCulled = false
    this.group.add(this.backdrop)

    const floorGeometry = new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE)
    floorGeometry.rotateX(-Math.PI / 2)
    this.floorMaterial = new THREE.ShaderMaterial({
      vertexShader: floorVertex,
      fragmentShader: floorFragment,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uStandby: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color() },
        uFocus: { value: new THREE.Vector3() },
        uOpacity: { value: 1 },
        uTime: this.time,
        uStations: { value: this.districts.map((d) => d.position) },
        uBoot: this.boot,
        uRingCenter: { value: RING_CENTER },
        uStops: { value: this.stops },
        uLit: { value: this.lit },
      },
    })
    this.floor = new THREE.Mesh(floorGeometry, this.floorMaterial)
    this.floor.renderOrder = -2
    this.group.add(this.floor)

    const u = this.floorMaterial.uniforms
    this.reliefUniforms = {
      uBody: { value: new THREE.Color() },
      uVoid: { value: new THREE.Color() },
      uStandby: u.uStandby,
      uGlow: u.uGlow,
      uFocus: u.uFocus,
      uTime: this.time,
      uStations: u.uStations,
      uBoot: this.boot,
      uRingCenter: u.uRingCenter,
      uStops: u.uStops,
      uLit: u.uLit,
    }
    this.reliefMaterial = new THREE.ShaderMaterial({
      vertexShader: reliefVertex,
      fragmentShader: reliefFragment,
      uniforms: this.reliefUniforms,
    })
    // 通路は台座の外周で円く切り落とす(台座の段の上を横切って、溝の線が貫いて見えるため)
    this.walkMaterial = new THREE.ShaderMaterial({
      vertexShader: reliefVertex,
      fragmentShader: reliefFragment,
      uniforms: this.reliefUniforms,
      defines: { WALK: 1 },
    })

    const shadowTexture = createShadowTexture()
    const shadowGeometry = new THREE.PlaneGeometry(1.1, 1.1)
    shadowGeometry.rotateX(-Math.PI / 2)
    const shadowMaterial = new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false })
    this.shadow = new THREE.Mesh(shadowGeometry, shadowMaterial)
    this.shadow.position.y = 0.002
    this.shadow.renderOrder = -1
    this.group.add(this.shadow)

    this.disposables.push(
      backdropGeometry,
      this.backdropMaterial,
      floorGeometry,
      this.floorMaterial,
      shadowTexture,
      shadowGeometry,
      shadowMaterial,
      this.reliefMaterial,
      this.walkMaterial,
    )
  }

  /**
   * 立ち位置の台座と、それをつなぐ通路を置く(Blender で作った world.glb)。読めなかった時は
   * 平らな床のまま。ウィンドウの枠もここで受け取り、パネルを作る時に使う
   */
  async loadRelief(url: string) {
    // meshopt のデコーダはキーボードと共有する。読込を待つ間に幕の裏で取ってくる
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
      import("three/examples/jsm/loaders/GLTFLoader.js"),
      import("three/examples/jsm/libs/meshopt_decoder.module.js"),
    ])
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    const gltf = await loader.loadAsync(url)
    const geometry = (name: string) => {
      const mesh = gltf.scene.getObjectByName(name) as THREE.Mesh | undefined
      return mesh?.geometry ?? null
    }
    const pad = geometry("pad")
    const ring = geometry("ring")
    this.frameGeometry = geometry("frame")
    if (!pad || !ring) return

    const pads = new THREE.InstancedMesh(pad, this.reliefMaterial, this.stops.length)
    const dummy = new THREE.Object3D()
    this.stops.forEach((p, i) => {
      dummy.position.set(p.x, -RELIEF_STACK * i, p.z)
      dummy.updateMatrix()
      pads.setMatrixAt(i, dummy.matrix)
    })
    pads.frustumCulled = false
    // 通路の輪は円の中心に置く。台座より少し低くして、台座の縁へ乗り上げる形にする
    const walk = new THREE.Mesh(ring, this.walkMaterial)
    walk.position.set(RING_CENTER.x, -RELIEF_STACK * (this.stops.length + 1), RING_CENTER.z)
    this.group.add(pads, walk)
    this.disposables.push(pads, pad, ring)
    if (this.frameGeometry) this.disposables.push(this.frameGeometry)
    this.floor.position.y = -RELIEF_DEPTH
  }

  /**
   * 立ち位置と歩く道筋・カメラの位置のまわりは空けて、アバターや手前に重ならないようにする
   * (カメラの直前に来ると画面いっぱいのぼやけた塊になる)
   */
  private isCrowded(p: THREE.Vector3, clearance: number) {
    if (Math.abs(Math.hypot(p.x - RING_CENTER.x, p.z - RING_CENTER.z) - RING_RADIUS) < clearance) return true
    return (
      this.districts.some((d) => Math.hypot(d.position.x - p.x, d.position.z - p.z) < clearance + 0.5) ||
      this.avoidCameras.some((c) => c.distanceTo(p) < clearance) ||
      this.avoidProps.some((c) => c.distanceTo(p) < clearance)
    )
  }

  /** 起動した区画の id(並びは立ち位置の順) */
  get bootedIds(): string[] {
    return this.districts.filter((_, i) => this.boot.value[i] < NOT_BOOTED).map((d) => d.id)
  }

  /**
   * アバターの位置から、区画の起動と通路の明かりを進める。描画しないフレームでも呼ぶ
   * (舞台を隠している間に歩いた分も点けておく)。起動した区画が増えたら true
   */
  observe(elapsed: number, avatar: THREE.Vector3): boolean {
    if (this.still) return false
    let booted = false
    this.districts.forEach((district, i) => {
      if (this.boot.value[i] < NOT_BOOTED) return
      if (Math.hypot(district.position.x - avatar.x, district.position.z - avatar.z) > BOOT_RADIUS) return
      this.boot.value[i] = elapsed
      booted = true
    })
    const dx = avatar.x - RING_CENTER.x
    const dz = avatar.z - RING_CENTER.z
    if (Math.abs(Math.hypot(dx, dz) - RING_RADIUS) <= CORRIDOR_HALF_WIDTH * 1.5) {
      let theta = Math.atan2(dx, -dz)
      if (theta < 0) theta += Math.PI * 2
      const j = Math.min(Math.floor(theta / RING_STEP), RING_STOPS - 1)
      const s = (theta - j * RING_STEP) * RING_RADIUS
      const range = this.lit[j]
      if (range.x > range.y) range.set(s - CORRIDOR_LEAD, s + CORRIDOR_LEAD)
      else range.set(Math.min(range.x, s - CORRIDOR_LEAD), Math.max(range.y, s + CORRIDOR_LEAD))
    }
    // 最後の区画が起動したら、入口へ戻る区間も点けて輪を閉じる
    if (this.closingAt === NOT_BOOTED && this.boot.value[DISTRICTS - 1] < NOT_BOOTED) this.closingAt = elapsed
    return booted
  }

  /**
   * アバターを照らす明るさ(0〜1)。区画の外の暗い通路を歩いている間は落とし、
   * 起動した区画に入ると明るくなる
   */
  lightLevel(avatar: THREE.Vector3): number {
    if (this.still) return 1
    let level = 0
    this.districts.forEach((district, i) => {
      const age = this.time.value - this.boot.value[i]
      if (age < 0) return
      const near = Math.exp(-Math.hypot(district.position.x - avatar.x, district.position.z - avatar.z) * 0.35)
      level = Math.max(level, near * THREE.MathUtils.smoothstep(age, 0, 0.9))
    })
    return DIM_LIGHT + (1 - DIM_LIGHT) * level
  }

  /**
   * 区画の奥のホログラムのパネルを作る。図柄の描画とシェーダの準備が重いので、イントロの後に呼ぶ。
   * 既に起動している区画のパネルは、作った時点から開く
   */
  async addPanels(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene, small: boolean) {
    if (this.panels) return
    const panels = new HoloPanels({
      districts: this.districts,
      perDistrict: small ? 2 : 3,
      boot: this.boot,
      near: this.near,
      time: this.time,
      born: this.still ? -100 : this.time.value,
      avoid: (p) => this.isCrowded(p, 1.6),
      small,
      frameGeometry: this.frameGeometry,
    })
    if (this.palette) panels.setColor(this.palette.glow, this.reliefBody(this.palette))
    await renderer.compileAsync(panels.mesh, camera, scene)
    this.panels = panels
    this.group.add(panels.mesh)
  }

  /** 台座・通路・ウィンドウの枠の地の色(虚空より少し明るい紺) */
  private reliefBody(palette: WorldPalette) {
    return palette.void.clone().lerp(palette.standby, 0.45)
  }

  setPalette(palette: WorldPalette) {
    this.palette = palette
    const u = this.floorMaterial.uniforms
    ;(u.uStandby.value as THREE.Color).copy(palette.standby)
    ;(u.uGlow.value as THREE.Color).copy(palette.glow)
    u.uOpacity.value = FLOOR_OPACITY
    const b = this.backdropMaterial.uniforms
    ;(b.uVoid.value as THREE.Color).copy(palette.void)
    ;(b.uHorizon.value as THREE.Color).copy(palette.horizon)
    const r = this.reliefUniforms
    ;(r.uVoid.value as THREE.Color).copy(palette.void)
    ;(r.uBody.value as THREE.Color).copy(this.reliefBody(palette))
    this.panels?.setColor(palette.glow, this.reliefBody(palette))
  }

  /** presence: アバターが見えている度合い(ワープで消えている間は足元の影も消す) */
  update(elapsed: number, delta: number, avatarPosition: THREE.Vector3, camera: THREE.Camera, presence = 1) {
    this.time.value = elapsed
    if (elapsed >= this.closingAt) {
      const range = this.lit[RING_STOPS - 1]
      range.y = Math.max(range.y, (elapsed - this.closingAt) * CLOSING_SPEED)
      if (range.x > range.y) range.x = -1
      else range.x = Math.min(range.x, -1)
    }
    ;(this.floorMaterial.uniforms.uFocus.value as THREE.Vector3).copy(avatarPosition)
    this.shadow.position.x = avatarPosition.x
    this.shadow.position.z = avatarPosition.z
    ;(this.shadow.material as THREE.MeshBasicMaterial).opacity = presence
    this.backdrop.position.copy(camera.position)
    this.districts.forEach((district, i) => {
      const d = Math.hypot(district.position.x - avatarPosition.x, district.position.z - avatarPosition.z)
      this.near.value[i] = NEAR_FLOOR + (1 - NEAR_FLOOR) * Math.exp(-d * 0.45)
    })

    if (!this.still) {
      const target = HORIZON_MIN + ((1 - HORIZON_MIN) * this.bootedIds.length) / this.districts.length
      this.power += (target - this.power) * (1 - Math.exp(-delta * 0.8))
    }
    this.backdropMaterial.uniforms.uPower.value = this.power
    // 区画が起動した瞬間、地平線の帯を一度強く光らせる(床の光の輪は画面の下端にしか映らないため)
    let flash = 0
    for (const boot of this.boot.value) {
      const age = elapsed - boot
      if (age >= 0) flash = Math.max(flash, Math.sin(Math.min(age / BOOT_FLASH_SEC, 1) * Math.PI) * BOOT_FLASH)
    }
    this.backdropMaterial.uniforms.uFlash.value = this.still ? 0 : flash
  }

  dispose() {
    for (const d of this.disposables) d.dispose()
    this.panels?.dispose()
  }
}
