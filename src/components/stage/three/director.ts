import * as THREE from "three"
import { KEYBOARD_CLIPS, OUTRO_CLIPS, PRODUCTS_CLIPS, TECH_STACK_CLIPS } from "@/components/vrm/vrmAssets"
import type { CurtainBridge, IntroKind, StageInputs, StationId } from "../types"
import type { AvatarRig } from "./avatarRig"
import {
  CameraRig,
  STAGE_FOV,
  copyPose,
  createPose,
  distanceForFraming,
  shortestAngle,
  type CameraPose,
} from "./cameraRig"
import { whenIdleAfter } from "./idle"
import type { HeldHands, KeyboardShowcase } from "./keyboardShowcase"
import { ProductPanels, type PanelTargets } from "./productPanels"
import { RING_RADIUS, RING_STEP, ringPoint, ringYaw } from "./ring"
import { AvatarWarp, WarpBurst } from "./warp"

type Framing = "full" | "knees" | "thigh" | "waist"

interface Station {
  position: THREE.Vector3
  /** カメラの方位(rad)。立ち位置ごとに少しずつ変えて、移動したことを背景の見え方で伝える */
  cameraYaw: number
  framing: Framing
}

/** 円周上の stop 番目(入口が 0)の立ち位置 */
function ringStation(stop: number, framing: Framing): Station {
  return { position: ringPoint(stop * RING_STEP), cameraYaw: ringYaw(stop * RING_STEP), framing }
}

const STATIONS: Record<StationId, Station> = {
  hero: ringStation(1, "knees"),
  keyboard: ringStation(2, "waist"),
  products: ringStation(3, "thigh"),
  tech: ringStation(4, "thigh"),
  outro: ringStation(5, "full"),
}
const INTRO_START = ringPoint(0)
// 棚はカメラから見てアバターの奥に置く(手前に置くと立ち姿にパネルが重なって見える)
const SHELF_DEPTH = 2.6 // m
const SHELF_POSITION = STATIONS.products.position
  .clone()
  .add(
    new THREE.Vector3(
      -Math.sin(STATIONS.products.cameraYaw) * SHELF_DEPTH,
      0,
      -Math.cos(STATIONS.products.cameraYaw) * SHELF_DEPTH,
    ),
  )
const CAMERA_PITCH = 0.07
// 組み立てる作業台。寄りの画角にアバターが入らないよう、画面で見て右へ離して腰の高さに浮かべる。
// 組み上がると両手まで飛んでくる
const KEYBOARD_BENCH_SIDE = 0.95 // m
const KEYBOARD_BENCH_FORWARD = 0.25 // m
const KEYBOARD_BENCH_ABOVE_HIPS = 0.04 // m
// 組み立て中に画面の幅のどれだけをキーボードに使うか(横のテキストは隠しておく)
const KEYBOARD_SCREEN_WIDTH = 0.62
const KEYBOARD_SCREEN_WIDTH_PORTRAIT = 0.88
// 組み立て中は手元を見下ろす寄りの構図にする(製品プロモーションのマクロ撮影)
const KEYBOARD_CLOSE_PITCH = 0.85 // rad
// キーボードの幅(0.31m)に左右の余白を足した、寄りで KEYBOARD_SCREEN_WIDTH に収める幅
const KEYBOARD_FRAME_WIDTH = 0.38 // m
const KEYBOARD_ORBIT = 0.16 // rad。組み立て中にゆっくり回り込む振れ幅
// 組み上がってから持ち上げ始めるまでの間(完成の一瞬を見せる)
const KEYBOARD_ADMIRE_SEC = 0.6
// keyboard-show の中で、作業台から両手へ飛ばし始める時点(手を差し出し始めたところ)
const KEYBOARD_GRAB_AT = 0.12

export const STAGE_PATH = [INTRO_START, ...Object.values(STATIONS).map((s) => s.position)]
/** 各立ち位置を撮るカメラのおおよその位置。背景の小物がレンズ直前に来ないよう避けるのに使う */
// 構図(スロットの大きさ)で距離が変わるため、視線に沿って数点取る
export const CAMERA_SPOTS = [
  new THREE.Vector3(0, 1.2, 1.2),
  ...Object.values(STATIONS).flatMap((s) =>
    [1.5, 3, 4.5, 6].map((d) =>
      s.position.clone().add(new THREE.Vector3(Math.sin(s.cameraYaw) * d, 1.2, Math.cos(s.cameraYaw) * d)),
    ),
  ),
]

/** 起動する区画(立ち位置ごと) */
export const STAGE_DISTRICTS = (Object.keys(STATIONS) as StationId[]).map((id) => ({
  id,
  position: STATIONS[id].position,
  cameraYaw: STATIONS[id].cameraYaw,
}))
/** 立ち位置のまわりに出す小物(作業台・棚)。背景の小物がこれらに重ならないよう避けるのに使う */
export const STAGE_PROPS = [
  SHELF_POSITION,
  STATIONS.keyboard.position
    .clone()
    .add(
      new THREE.Vector3(
        Math.sin(STATIONS.keyboard.cameraYaw) * KEYBOARD_BENCH_FORWARD +
          Math.cos(STATIONS.keyboard.cameraYaw) * KEYBOARD_BENCH_SIDE,
        1,
        Math.cos(STATIONS.keyboard.cameraYaw) * KEYBOARD_BENCH_FORWARD -
          Math.sin(STATIONS.keyboard.cameraYaw) * KEYBOARD_BENCH_SIDE,
      ),
    ),
]

// 幕を支える両手・振る手が横に張り出す幅(m、余白込み)
const INTRO_HAND_SPAN = 0.68
// ワープの段ごとの長さ。移動中もコンテンツは表示されているので、全体で1.7秒以内に収める
const WARP_OUT_SEC = 0.36
// 消えきってから光の粒が走り出す(カメラが動き出す)までの間。すぐ動くと慌ただしく見える
const WARP_HOLD_SEC = 0.28
const WARP_IN_SEC = 0.56
// 光の粒が通路を走る速さ(m/s)と、その時間の下限・上限(近い区画でも一瞬で終わらせない)
const WARP_FLY_SPEED = 11
const WARP_FLY_MIN_SEC = 0.45
const WARP_FLY_MAX_SEC = 0.75
// 幕の後の最初のワープ。寄りの構図から Hero の構図まで大きく動くので、少し長くとる
const INTRO_FLY_SEC = 1.0
// カメラは光の粒より少し遅れて着く(現れ始めた姿を、回り込みの終わりで捉える)
const SWOOP_TAIL_SEC = 0.3
// 移動の途中で、カメラを下げて見上げる(煽る)量と、引く・回り込む量
const SWOOP_PITCH = 0.26 // rad
const SWOOP_DISTANCE = 0.7 // m
const SWOOP_YAW = 0.24 // rad
// 移動の途中で、注視点を光の粒へ寄せる強さ(山の付近では粒をそのまま追う)
const SWOOP_FOLLOW = 1.8
const TURN_RATE = 7 // 1/s
const PULSE_TIME_SCALE = 3 // present-card.vrma(2.7秒)をテンポよく見せる
const PANEL_DOCK_DEPTH = 1.3 // m
// curtain-lift.vrma で両手が頭上に届く時刻。その場で上げる時はスロットの枠内で手が画面上端まで
// 届かないので、ここで手放して残りは幕自身に上がらせる
const LIFT_RELEASE_SEC = 1.3
// 幕は全面を覆った位置から始まる。しゃがんだ手の高さへ一瞬で跳ぶと裾がワープして見える
const LIFT_HEM_BLEND_SEC = 0.45
// 持ち上げの途中で手が少し沈んだだけでは手放さない
const HEM_RELEASE_DROP_PX = 24
// 手が下がったかを見始めるまでの秒数。最初の数フレームはクリップが当たる前の姿勢で、
// 手の高さが実際より高く出る
const HEM_WATCH_AFTER_SEC = 0.5

// 隣のセクションが画面のこの割合まで入ってきたら消し始める / ここまで戻ったら出し直す
const KEYBOARD_LEAVE_INTRUSION = 0.12
const KEYBOARD_SETTLE_INTRUSION = 0.03

// 幕が上がりきる(約0.8秒)までの間。この間にシェーダのコンパイルが入ると幕が途中で止まって見える
const KEYBOARD_LOAD_DELAY_MS = 1000

/** from から to へ k(0〜1)だけ寄せた構図を out に入れる。out は to と同じでもよい */
function blendPose(out: CameraPose, from: CameraPose, to: CameraPose, k: number) {
  out.target.lerpVectors(from.target, to.target, k)
  out.yaw = from.yaw + shortestAngle(to.yaw - from.yaw) * k
  out.pitch = THREE.MathUtils.lerp(from.pitch, to.pitch, k)
  out.distance = THREE.MathUtils.lerp(from.distance, to.distance, k)
  out.anchor.lerpVectors(from.anchor, to.anchor, k)
}

/** ease-in-out。演出の山を自然に見せるため、タイムラインの補間はすべてこれを通す */
function smooth(t: number) {
  const x = Math.min(Math.max(t, 0), 1)
  return x * x * (3 - 2 * x)
}

interface Travel {
  kind: "travel"
  to: StationId
  stage: "out" | "fly" | "in"
  /** 今の段に入ってからの秒数 */
  t: number
  /** 消え始めた時点の消え具合(現れる途中で次へ移る時は 0 より大きい) */
  from: number
  /** 光の粒が走る、円周上の角度(rad)の始点と終点 */
  d0: number
  d1: number
  flySec: number
  /** 回り込みを始めてからの秒数 */
  swoopT: number
  intro: boolean
}

type Phase =
  | { kind: "intro"; t: number; fired: Set<string> }
  | { kind: "lift"; id: StationId; t: number }
  | Travel
  | { kind: "station"; id: StationId; t: number }

const STATION_IDS = Object.keys(STATIONS) as StationId[]

/** 立ち位置の、円周上の角度(rad、入口が 0) */
function stationAngle(id: StationId) {
  return (STATION_IDS.indexOf(id) + 1) * RING_STEP
}

/**
 * 円周上の角度 from から立ち位置 to まで回る角度。近い向きに回り(Hero → Outro は入口を通る)、
 * ちょうど反対側の時はセクションの順に進む向きにする
 */
function ringTurn(from: number, to: StationId) {
  const turn = shortestAngle(stationAngle(to) - from)
  return Math.abs(turn) > Math.PI - 1e-6 ? Math.PI : turn
}

type ProductPhase = "toShelf" | "receive" | "turnBack" | "present" | "rest"

export interface DirectorContext {
  avatar: AvatarRig
  rig: CameraRig
  inputs: StageInputs
  curtain: CurtainBridge | null
  viewport: { width: number; height: number }
  setVisible: (visible: boolean) => void
  onIntroDone: () => void
  scene: THREE.Scene
  renderer: THREE.WebGLRenderer
  /** reduced-motion。移動の演出をせず、その場へ立たせる */
  still: boolean
}

export class Director {
  private phase: Phase
  private yaw = 0
  private targetYaw = 0
  private lastTechToken: number
  private productIndex = -1
  private productPhase: ProductPhase = "rest"
  private productT = 0
  private panels: ProductPanels | null = null
  private keyboard: KeyboardShowcase | null = null
  private keyboardRequested = false
  private disposed = false
  private keyboardT = 0
  private keyboardShown = false
  private readonly closePose: CameraPose = {
    target: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
    distance: 1,
    anchor: new THREE.Vector2(),
  }
  private readonly hands: HeldHands = {
    left: new THREE.Vector3(),
    right: new THREE.Vector3(),
    yaw: 0,
  }
  private readonly panelTargets: PanelTargets = {
    heldPos: new THREE.Vector3(),
    heldQuat: new THREE.Quaternion(),
    dockPos: new THREE.Vector3(),
    dockQuat: new THREE.Quaternion(),
    dockSize: new THREE.Vector2(1, 0.56),
  }
  private introDoneFired = false
  /** 前フレームで舞台を隠していたか(どのセクションにも立ち位置が無い) */
  private hidden = false
  private curtainAttached = false
  /** 裾の最も高い位置(px)。手が下がり始めたら手放す */
  private highestHem = Infinity
  /** 世界の明かりを点けていく位置。普段はアバターの足元、ワープ中は通路を走る光の粒 */
  readonly focus = new THREE.Vector3()
  /** アバターが見えている度合い(足元の影に使う) */
  presence = 1
  private readonly warp: AvatarWarp
  private readonly burst = new WarpBurst()
  private warpAmount = 0
  /** アバター(ワープ中は光の粒)がいる位置の、円周上の角度(rad)。一周を超えても丸めない */
  private ringAt = 0
  private readonly swoopFrom = createPose()
  private readonly swoopTo = createPose()
  private readonly tmp = new THREE.Vector3()
  private readonly tmp2 = new THREE.Vector2()
  private readonly yAxis = new THREE.Vector3(0, 1, 0)

  constructor(
    private readonly ctx: DirectorContext,
    intro: IntroKind,
  ) {
    this.lastTechToken = ctx.inputs.techToken.current
    this.warp = new AvatarWarp(ctx.avatar.vrm.scene, ctx.avatar.metrics.headTop + 0.05)
    this.burst.setCenter(ctx.avatar.metrics.chest - 0.15)
    ctx.scene.add(this.burst.group)
    const active = this.activeStation()
    if (intro === "full") {
      this.phase = { kind: "intro", t: 0, fired: new Set() }
      this.curtainAttached = true
      this.placeAt(INTRO_START, 0)
      this.introCloseUp(this.ctx.rig.goal)
      this.ctx.rig.snap()
      ctx.avatar.play("curtain-lift", { fade: 0, once: true })
    } else if (intro === "lift" && active) {
      this.phase = { kind: "lift", id: active, t: 0 }
      this.curtainAttached = true
      this.placeAt(STATIONS[active].position, 0)
      this.ringAt = stationAngle(active)
      this.stationPose(active, this.ctx.rig.goal, STATIONS[active].position)
      this.faceCamera(true)
      this.ctx.rig.snap()
      ctx.avatar.play("curtain-lift", { fade: 0, once: true })
    } else {
      // 立ち位置の無いセクション(モバイルの Products / Tech Stack)で開いた時は、幕を
      // 持ち上げる役がいないので幕自身に上がらせる
      if (intro === "lift") this.ctx.curtain?.liftAway()
      const id = active ?? "hero"
      this.phase = { kind: "station", id, t: 0 }
      this.placeAt(STATIONS[id].position, 0)
      this.ringAt = stationAngle(id)
      this.arrive(id)
      this.stationPose(id, this.ctx.rig.goal, STATIONS[id].position)
      this.faceCamera(true)
      this.ctx.rig.snap()
      this.finishIntro()
    }
  }

  /** 幕の下で既に立っている演出か(canvasをフェードインさせずに表示する必要がある) */
  get isIntro() {
    return this.phase.kind === "intro" || this.phase.kind === "lift"
  }

  skipIntro() {
    if (this.phase.kind === "travel" && this.phase.intro) {
      this.teleport(this.activeStation() ?? this.phase.to)
      this.finishIntro()
      return
    }
    if (this.phase.kind !== "intro" && this.phase.kind !== "lift") return
    this.releaseCurtain()
    const id = this.activeStation() ?? "hero"
    this.placeAt(STATIONS[id].position, this.yaw)
    this.ringAt = stationAngle(id)
    this.phase = { kind: "station", id, t: 0 }
    this.arrive(id)
    this.stationPose(id, this.ctx.rig.goal, STATIONS[id].position)
    this.faceCamera(true)
    this.ctx.rig.followRate = 4
    this.ctx.rig.snap()
    this.finishIntro()
  }

  /** E2E 用: ワープのどの段にいるか */
  get warpStage(): Travel["stage"] | null {
    return this.phase.kind === "travel" ? this.phase.stage : null
  }

  update(delta: number, elapsed: number) {
    const { avatar } = this.ctx
    this.focus.copy(avatar.root.position)

    if (this.phase.kind === "intro") {
      this.updateIntro(delta)
    } else if (this.phase.kind === "lift") {
      this.updateLift(delta)
    } else {
      this.updateStations(delta, elapsed)
    }

    this.yaw += shortestAngle(this.targetYaw - this.yaw) * (1 - Math.exp(-TURN_RATE * delta))
    avatar.root.rotation.y = this.yaw

    const cam = this.ctx.rig.camera
    if (this.isWatchingKeyboard()) {
      // 組み立て中は手元を見る
      this.keyboard!.center(avatar.lookTarget.position)
    } else {
      avatar.lookTarget.position.copy(cam.position)
      avatar.lookTarget.position.x += avatar.pointer.x * 0.35
      avatar.lookTarget.position.y -= avatar.pointer.y * 0.25
    }

    this.publishArrival()

    if (this.panels) {
      // 棚は Products にいる間(と現れ始めてから)だけ見せる。他のセクションでは背景の奥に
      // サムネイルがちらついて、手前のテキストの邪魔になる
      const atProducts =
        (this.phase.kind === "station" && this.phase.id === "products") ||
        (this.phase.kind === "travel" && this.phase.to === "products" && this.phase.stage === "in")
      this.panels.group.visible = atProducts
      this.updatePanelTargets()
      this.panels.update(delta, elapsed, this.panelTargets)
    }
  }

  /**
   * アバターが立っているセクション以外に data-arrival="pending" を付けて、文字を隠させる。
   * スクロールで入ってくる途中や、ワープで向かっている途中に文字が出ると、着いてから組み立てで
   * 隠す・カメラが後から追いつくといった、出てはまた消える動きに見える
   */
  private publishArrival() {
    const phase = this.phase
    const here = phase.kind === "station" ? phase.id : null
    for (const [id, slot] of this.ctx.inputs.slots) {
      const arrival = id === here ? "here" : "pending"
      if (slot.dataset.arrival !== arrival) slot.dataset.arrival = arrival
    }
  }

  /** アバターの演技(avatar.update)の後に呼ぶ。手の位置に持ち物を合わせるため */
  lateUpdate(delta: number, elapsed: number) {
    const keyboard = this.keyboard
    if (!keyboard) return
    const { avatar } = this.ctx
    avatar.leftHand?.getWorldPosition(this.hands.left)
    avatar.rightHand?.getWorldPosition(this.hands.right)
    this.hands.yaw = this.yaw
    keyboard.update(delta, elapsed, this.hands)
    // 組み立ての進み具合をDOMから読めるようにする(E2Eは本番ビルドで動かすため dev フックが無い)
    const slot = this.ctx.inputs.slots.get("keyboard")
    if (slot && slot.dataset.keyboard !== keyboard.state) slot.dataset.keyboard = keyboard.state
  }

  // ---------------------------------------------------------------- intro

  private introCloseUp(pose: CameraPose) {
    const m = this.ctx.avatar.metrics
    pose.target.set(INTRO_START.x, m.eye - 0.12, INTRO_START.z)
    pose.yaw = 0
    pose.pitch = 0.02
    pose.distance = this.closeUpDistance(1.15)
    pose.anchor.set(0.5, 0.5)
  }

  /**
   * 寄りの距離。縦長の画面では横の画角が狭く、幕を押し上げる両手や振る手が画面の外に
   * 出てしまうため、手の幅(INTRO_HAND_SPAN)が収まる距離まで引く
   */
  private closeUpDistance(distance: number) {
    const { width, height } = this.ctx.viewport
    const halfTan = Math.tan(THREE.MathUtils.degToRad(STAGE_FOV / 2)) * (width / height)
    return Math.max(distance, INTRO_HAND_SPAN / 2 / halfTan)
  }

  private updateIntro(delta: number) {
    const phase = this.phase as Extract<Phase, { kind: "intro" }>
    phase.t += delta
    const t = phase.t
    const { avatar, rig } = this.ctx
    const once = (key: string, run: () => void) => {
      if (phase.fired.has(key)) return
      phase.fired.add(key)
      run()
    }

    const lift = avatar.duration("curtain-lift") || 2.4
    const greet = avatar.duration("greet-near") || 2.6
    const greetStart = lift - 0.35
    const smileAt = greetStart + greet * 0.55
    const warpAt = greetStart + greet - 0.2

    if (this.curtainAttached) this.trackCurtain(t > lift + 0.3, 1, t > HEM_WATCH_AFTER_SEC)

    if (t >= greetStart) {
      once("greet", () => avatar.play("greet-near", { fade: 0.35, once: true }))
      const k = smooth((t - greetStart) / 1.2)
      rig.goal.distance = this.closeUpDistance(1.15 - 0.15 * k)
    }

    // 手を振り終わるところで、にっこり笑ってから消える
    if (t >= smileAt) avatar.setSmile(0.6 + 0.4 * smooth((t - smileAt) / 0.4))

    if (t >= warpAt) this.beginTravel("hero", true)
  }

  /** 幕の裾を、持ち上げている手の位置に合わせる */
  private updateLift(delta: number) {
    const phase = this.phase as Extract<Phase, { kind: "lift" }>
    phase.t += delta
    const { avatar, rig } = this.ctx
    this.stationPose(phase.id, rig.goal, STATIONS[phase.id].position)
    if (this.curtainAttached) {
      this.trackCurtain(
        phase.t > LIFT_RELEASE_SEC,
        smooth(phase.t / LIFT_HEM_BLEND_SEC),
        phase.t > Math.max(LIFT_HEM_BLEND_SEC, HEM_WATCH_AFTER_SEC),
      )
    }
    if (phase.t >= (avatar.duration("curtain-lift") || 2.4)) {
      this.phase = { kind: "station", id: phase.id, t: 0 }
      this.arrive(phase.id)
      this.finishIntro()
    }
  }

  /** blend: 0 で全面を覆う位置、1 で手の位置 */
  private trackCurtain(force: boolean, blend = 1, watchLowering = true) {
    const { avatar, rig, viewport, curtain } = this.ctx
    if (!curtain) {
      this.curtainAttached = false
      return
    }
    avatar.upperHandPosition(this.tmp)
    // 手首のボーンなので、指先の分だけ上に裾を置く
    this.tmp.y += 0.1
    rig.camera.updateMatrixWorld()
    const hem = rig.project(this.tmp, viewport.width, viewport.height, this.tmp2).y
    // 縦長の画面ではカメラが引いているため、手が画面の上端まで届かない。腕を下ろし始めても
    // 付いていくと、上がった画用紙が顔の前へ下りてくる
    const lowering =
      watchLowering && this.highestHem < viewport.height * 0.5 && hem > this.highestHem + HEM_RELEASE_DROP_PX
    if (hem <= 0 || force || lowering) {
      this.releaseCurtain()
      return
    }
    if (watchLowering) this.highestHem = Math.min(this.highestHem, hem)
    curtain.setHem(THREE.MathUtils.lerp(viewport.height, Math.min(hem, viewport.height), blend))
  }

  private releaseCurtain() {
    if (!this.curtainAttached) return
    this.curtainAttached = false
    this.ctx.curtain?.liftAway()
  }

  private finishIntro() {
    if (this.introDoneFired) return
    this.introDoneFired = true
    this.ctx.onIntroDone()
    this.preloadNear()
  }

  // ---------------------------------------------------------------- stations

  /** 画面中央の水平線を含むセクションのスロット */
  activeStation(): StationId | null {
    const mid = this.ctx.viewport.height / 2
    for (const [id, slot] of this.ctx.inputs.slots) {
      const section = slot.closest("section") ?? slot
      const rect = section.getBoundingClientRect()
      if (rect.top <= mid && rect.bottom > mid) return id
    }
    return null
  }

  private updateStations(delta: number, elapsed: number) {
    const { avatar, rig } = this.ctx
    const active = this.activeStation()
    this.ctx.setVisible(active !== null)

    const current = this.phase.kind === "travel" ? this.phase.to : (this.phase as { id: StationId }).id
    if (active && active !== current) {
      if (this.hidden || this.ctx.still) this.teleport(active)
      else this.beginTravel(active, false)
    }
    this.hidden = active === null

    if (this.phase.kind === "travel") {
      // 舞台を隠したら、見えないところで演出を続けずにその場へ着かせる
      if (active === null && !this.phase.intro) this.teleport(this.phase.to)
      else this.updateTravel(delta, elapsed)
      return
    }

    const station = this.phase as Extract<Phase, { kind: "station" }>
    station.t += delta
    this.stationPose(station.id, rig.goal, STATIONS[station.id].position)
    if (station.id !== "products" || this.productPhase === "rest" || this.productPhase === "present") {
      this.faceCamera(false)
    }

    if (station.id === "outro" && station.t > avatar.duration("greet-wave") && avatar.current() === "greet-wave") {
      avatar.play("hero-idle", { fade: 0.6 })
    }
    if (station.id === "hero" && station.t > 3 && avatar.current() === "v-sign") {
      avatar.play("hero-idle", { fade: 0.8 })
    }
    if (station.id === "tech") this.updateTech()
    if (station.id === "products") this.updateProducts(delta)
    if (station.id === "keyboard") this.updateKeyboard(delta)
  }

  /** 誰も見ていない間に移動した場合は、演出をせずにその場へ立たせる */
  private teleport(to: StationId) {
    this.leaveKeyboard()
    this.endWarp()
    this.placeAt(STATIONS[to].position, this.yaw)
    this.ringAt = stationAngle(to)
    this.phase = { kind: "station", id: to, t: 0 }
    this.panels?.returnAll()
    this.productIndex = -1
    this.arrive(to)
    this.stationPose(to, this.ctx.rig.goal, STATIONS[to].position)
    this.faceCamera(true)
    this.ctx.avatar.settleSprings()
    this.ctx.rig.snap()
  }

  /**
   * ワープで to へ移る。消える途中・走っている途中で行き先が変わった時は、消え直さずに
   * 行き先だけを差し替える
   */
  private beginTravel(to: StationId, intro: boolean) {
    this.leaveKeyboard()
    this.panels?.returnAll()
    this.productPhase = "rest"
    this.productIndex = -1
    this.preload(to)

    const phase = this.phase
    if (phase.kind === "travel" && phase.stage === "out") {
      phase.to = to
      return
    }
    if (phase.kind === "travel" && phase.stage === "fly") {
      phase.to = to
      phase.d0 = this.ringAt
      phase.d1 = this.ringAt + ringTurn(this.ringAt, to)
      phase.flySec = this.flyDuration(phase.d0, phase.d1)
      phase.t = WARP_HOLD_SEC
      phase.swoopT = 0
      copyPose(this.swoopFrom, this.ctx.rig.current)
      return
    }
    this.phase = {
      kind: "travel",
      to,
      stage: "out",
      t: 0,
      from: this.warpAmount,
      d0: 0,
      d1: 0,
      flySec: 0,
      swoopT: 0,
      intro,
    }
  }

  private flyDuration(d0: number, d1: number) {
    return THREE.MathUtils.clamp((Math.abs(d1 - d0) * RING_RADIUS) / WARP_FLY_SPEED, WARP_FLY_MIN_SEC, WARP_FLY_MAX_SEC)
  }

  private updateTravel(delta: number, elapsed: number) {
    const travel = this.phase as Travel
    const { avatar, rig } = this.ctx
    const root = avatar.root.position
    const dest = STATIONS[travel.to].position
    travel.t += delta

    if (travel.stage === "out") {
      const k = Math.min(travel.t / WARP_OUT_SEC, 1)
      this.setWarp(travel.from + (1 - travel.from) * smooth(k), false)
      this.burst.vanish(k, root, elapsed)
      if (k >= 1) {
        travel.stage = "fly"
        travel.t = 0
        travel.d0 = this.ringAt
        travel.d1 = this.ringAt + ringTurn(this.ringAt, travel.to)
        travel.flySec = travel.intro ? INTRO_FLY_SEC : this.flyDuration(travel.d0, travel.d1)
        copyPose(this.swoopFrom, rig.current)
        // 回り込みは決めた曲線どおりに動かす(追従の遅れを挟むと、速さと山の位置が崩れる)
        rig.followRate = 40
        rig.targetRate = 40
      }
      return
    }

    if (travel.stage === "fly" && travel.t < WARP_HOLD_SEC) {
      this.burst.carry(this.focus, elapsed)
      return
    }
    travel.swoopT += delta
    const flyK = Math.min((travel.stage === "fly" ? travel.t - WARP_HOLD_SEC : travel.flySec) / travel.flySec, 1)
    if (travel.stage === "fly") {
      this.ringAt = THREE.MathUtils.lerp(travel.d0, travel.d1, smooth(flyK))
      ringPoint(this.ringAt, this.focus)
    }
    this.swoop(travel)

    if (travel.stage === "fly") {
      const k = flyK
      this.burst.carry(this.focus, elapsed)
      if (k >= 1) {
        travel.stage = "in"
        travel.t = 0
        this.placeAt(dest, this.yaw)
        this.faceCamera(true, this.swoopTo)
        avatar.settleSprings()
        if (travel.intro) {
          avatar.play("v-sign", { fade: 0, once: true })
          this.finishIntro()
        } else {
          this.arrive(travel.to)
        }
      }
      return
    }

    const k = Math.min(travel.t / WARP_IN_SEC, 1)
    this.setWarp(1 - smooth(k), true)
    this.burst.appear(k, dest, elapsed)
    if (k >= 1 && travel.swoopT >= travel.flySec + SWOOP_TAIL_SEC) {
      this.endWarp()
      avatar.setSmile(0.6)
      rig.followRate = 4
      rig.targetRate = 6
      this.phase = { kind: "station", id: travel.to, t: travel.intro ? 0 : WARP_IN_SEC }
    }
  }

  /** 元の構図から行き先の構図へ、途中でカメラを下げて見上げながら回り込む */
  private swoop(travel: Travel) {
    const goal = this.ctx.rig.goal
    this.stationPose(travel.to, this.swoopTo, STATIONS[travel.to].position)
    const k = Math.min(travel.swoopT / (travel.flySec + SWOOP_TAIL_SEC), 1)
    blendPose(goal, this.swoopFrom, this.swoopTo, smooth(k))
    // カメラは光の粒と同じ向きに円の中心のまわりを回す(blendPose の近い向きに任せると、
    // ちょうど反対側へ飛ぶ時に逆へ回ることがある)
    const ringTurned = travel.d1 - travel.d0
    const yawTurn = -ringTurned + shortestAngle(this.swoopTo.yaw - this.swoopFrom.yaw + ringTurned)
    goal.yaw = this.swoopFrom.yaw + yawTurn * smooth(k)
    const arc = Math.sin(Math.PI * k)
    const side = travel.d1 >= travel.d0 ? 1 : -1
    goal.pitch -= SWOOP_PITCH * arc
    goal.distance += SWOOP_DISTANCE * arc
    goal.yaw += SWOOP_YAW * arc * side
    // 走っている光の粒をカメラで追う
    if (travel.stage === "fly") {
      this.tmp.copy(this.focus)
      this.tmp.y += this.ctx.avatar.metrics.chest - 0.15
      goal.target.lerp(this.tmp, Math.min(arc * SWOOP_FOLLOW, 1))
    }
  }

  private setWarp(amount: number, appearing: boolean) {
    this.warpAmount = amount
    this.presence = 1 - amount
    this.warp.set(amount, appearing, this.ctx.avatar.root.position.y - 0.02)
  }

  private endWarp() {
    this.setWarp(0, true)
    this.burst.hide()
  }

  private arrive(id: StationId) {
    const { avatar } = this.ctx
    this.preload(id)
    switch (id) {
      case "hero":
        avatar.play("hero-idle", { fade: 0.5 })
        break
      case "outro":
        if (!avatar.play("greet-wave", { fade: 0.4, once: true })) avatar.play("hero-idle", { fade: 0.4 })
        break
      case "tech":
        this.lastTechToken = this.ctx.inputs.techToken.current
        if (!avatar.play("tech-idle", { fade: 0.5 })) avatar.play("hero-idle", { fade: 0.5 })
        break
      case "products":
        this.productIndex = -1
        avatar.play("hero-idle", { fade: 0.4 })
        break
      case "keyboard":
        avatar.play("hero-idle", { fade: 0.4 })
        this.enterKeyboard()
        break
    }
  }

  /** 近づいたセクションのクリップとパネルを読み始める */
  preloadNear() {
    const h = this.ctx.viewport.height
    for (const [id, slot] of this.ctx.inputs.slots) {
      const rect = (slot.closest("section") ?? slot).getBoundingClientRect()
      if (rect.top < h * 2 && rect.bottom > -h) this.preload(id)
    }
  }

  private preload(id: StationId) {
    const { avatar } = this.ctx
    if (id === "tech") void avatar.ensureClips(TECH_STACK_CLIPS)
    if (id === "outro") void avatar.ensureClips(OUTRO_CLIPS)
    // イントロ中は読まない: Hero のすぐ下なので「2画面以内」に最初から入り、GLB の解析と
    // シェーダの準備がイントロの演技やファーストビューの描画と取り合いになる
    if (id === "keyboard" && (this.introDoneFired || this.activeStation() === "keyboard")) {
      void avatar.ensureClips(KEYBOARD_CLIPS)
      if (!this.keyboardRequested) {
        this.keyboardRequested = true
        // 分解のシェーダや meshopt のデコーダは、ここへ来るまで読まない(最初の three 一式を軽くする)。
        // 幕を飛ばしてすぐここへ来た時も、幕が上がりきるのを待ってから重い準備を始める
        void whenIdleAfter(KEYBOARD_LOAD_DELAY_MS)
          .then(() => import("./keyboardShowcase"))
          .then(async ({ KeyboardShowcase }) => {
            if (this.disposed) return
            const keyboard = new KeyboardShowcase(this.ctx.renderer, this.ctx.scene, this.ctx.rig.camera)
            this.keyboard = keyboard
            this.placeKeyboard()
            this.ctx.scene.add(keyboard.group)
            await keyboard.load()
            if (this.disposed) return
            // 着いた後に読み終わったら、その場で始める
            if (this.phase.kind === "station" && this.phase.id === "keyboard") this.enterKeyboard()
          })
      }
    }
    if (id === "products") {
      void avatar.ensureClips(PRODUCTS_CLIPS)
      if (!this.panels && this.ctx.inputs.productThumbnails.length > 0) {
        this.panels = new ProductPanels(
          this.ctx.inputs.productThumbnails,
          SHELF_POSITION.clone(),
          STATIONS.products.cameraYaw,
        )
        this.ctx.scene.add(this.panels.group)
      }
    }
  }

  setWarpColors(glow: THREE.Color, hot: THREE.Color) {
    this.warp.setColor(glow)
    this.burst.setColors(glow, hot)
  }

  setAccent(color: THREE.Color, glow: THREE.Color) {
    this.panels?.setAccent(color)
    this.keyboard?.setColors(color, glow)
  }

  private updateTech() {
    const { avatar, inputs } = this.ctx
    const token = inputs.techToken.current
    if (token !== this.lastTechToken) {
      this.lastTechToken = token
      // 前の演技が終わっていなくても頭から再生し直す。カテゴリを連続で送られても
      // 都度反応できるように
      avatar.play("present-card", {
        fade: 0.04,
        once: true,
        timeScale: PULSE_TIME_SCALE,
        restart: true,
      })
    }
    if (avatar.current() === "present-card" && avatar.progress("present-card") >= 1) {
      if (!avatar.play("tech-idle", { fade: 0.12 })) avatar.play("hero-idle", { fade: 0.12 })
    }
  }

  private updateProducts(delta: number) {
    const { avatar, inputs } = this.ctx
    const panels = this.panels
    if (!panels || panels.count === 0) return

    const step = Math.min(Math.max(inputs.productStep.current, 0), panels.count - 1)
    if (step !== this.productIndex) {
      this.productIndex = step
      panels.returnAll()
      this.productPhase = "toShelf"
      this.productT = 0
      panels.shelfPosition(step, this.tmp)
      this.targetYaw = Math.atan2(this.tmp.x - avatar.root.position.x, this.tmp.z - avatar.root.position.z)
      avatar.play("walk", { fade: 0.2, timeScale: 0.55 })
    }

    this.productT += delta
    switch (this.productPhase) {
      case "toShelf":
        if (this.productT > 0.5) {
          this.productPhase = "receive"
          this.productT = 0
          if (!avatar.play("carry-hold", { fade: 0.25 })) avatar.play("hero-idle", { fade: 0.25 })
          panels.setState(step, "held")
        }
        break
      case "receive":
        if (this.productT > 0.6) {
          this.productPhase = "turnBack"
          this.productT = 0
          this.faceCamera(false)
        }
        break
      case "turnBack":
        if (this.productT > 0.55) {
          this.productPhase = "present"
          this.productT = 0
          avatar.play("present-push", { fade: 0.2, once: true })
        }
        break
      case "present": {
        const p = avatar.has("present-push") ? avatar.progress("present-push") : this.productT / 1.2
        if (p > 0.35) panels.setState(step, "docked")
        if (p >= 1) {
          this.productPhase = "rest"
          avatar.play("hero-idle", { fade: 0.5 })
        }
        break
      }
      case "rest":
        break
    }
  }

  private updatePanelTargets() {
    const { avatar, rig, inputs, viewport } = this.ctx
    const t = this.panelTargets
    avatar.handsMidpoint(t.heldPos)
    const forward = this.tmp.set(Math.sin(this.yaw), 0, Math.cos(this.yaw))
    t.heldPos.addScaledVector(forward, 0.14)
    t.heldPos.y += 0.06
    t.heldQuat.setFromAxisAngle(this.yAxis, this.yaw)

    const dock = inputs.productDock.current
    const rect = dock?.getBoundingClientRect()
    if (rect && rect.width > 0) {
      rig.rectToWorld(rect, viewport.width, viewport.height, PANEL_DOCK_DEPTH, t.dockPos, t.dockSize)
      t.dockQuat.copy(rig.camera.quaternion)
    } else {
      t.dockPos.copy(t.heldPos).addScaledVector(forward, 0.4)
      t.dockQuat.copy(t.heldQuat)
    }
  }

  // ---------------------------------------------------------------- keyboard

  private placeKeyboard() {
    const station = STATIONS.keyboard
    const forward = new THREE.Vector3(Math.sin(station.cameraYaw), 0, Math.cos(station.cameraYaw))
    const right = new THREE.Vector3(Math.cos(station.cameraYaw), 0, -Math.sin(station.cameraYaw))
    const bench = station.position
      .clone()
      .addScaledVector(forward, KEYBOARD_BENCH_FORWARD)
      .addScaledVector(right, KEYBOARD_BENCH_SIDE)
    bench.y = this.ctx.avatar.metrics.hips + KEYBOARD_BENCH_ABOVE_HIPS
    this.keyboard?.place(bench, station.cameraYaw)
  }

  private enterKeyboard() {
    const keyboard = this.keyboard
    if (!keyboard?.loaded) return
    this.keyboardT = 0
    this.keyboardShown = false
    keyboard.enter()
    const current = this.ctx.avatar.current()
    if (current === "keyboard-show" || current === "keyboard-hold") this.ctx.avatar.play("hero-idle", { fade: 0.5 })
  }

  private leaveKeyboard() {
    if (!this.keyboard) return
    this.keyboard.leave()
    this.ctx.rig.followRate = 4
  }

  private isWatchingKeyboard() {
    return (
      this.phase.kind === "station" &&
      this.phase.id === "keyboard" &&
      (this.keyboard?.state === "assembling" || this.keyboard?.state === "assembled")
    )
  }

  private updateKeyboard(delta: number) {
    const keyboard = this.keyboard
    const { avatar, rig } = this.ctx
    if (!keyboard?.loaded) return

    // 次のセクションへ移る判定(画面中央)を待つと、カメラが歩きに付いて行った後に消えて見えない。
    // セクションが動き出した時点で消し始め、戻ってきたら手に持った姿で出し直す
    const placement = this.keyboardSectionPlacement()
    if (placement === "leaving" && keyboard.state !== "hidden") this.leaveKeyboard()
    if (placement === "settled" && keyboard.state === "hidden") this.enterKeyboard()

    if (keyboard.state === "assembling" || keyboard.state === "assembled") {
      this.keyboardCloseUp(rig.goal)
      rig.followRate = 2.2
    } else if (keyboard.state === "handoff") {
      // 寄りのまま一気に引くと、作業台からアバターへ向かう途中でカメラが顔をかすめる。
      // 飛んでいくキーボードを寄りで追い、手に収まるにつれて両手で見せる構図へ引く
      this.keyboardCloseUp(this.closePose)
      blendPose(rig.goal, this.closePose, rig.goal, keyboard.handoffProgress)
      rig.followRate = 2.2
    } else {
      // 持ち上げたら、両手で見せている姿まで引く
      rig.followRate = 1.4
    }

    if (keyboard.state === "assembled") {
      this.keyboardT += delta
      if (this.keyboardT >= KEYBOARD_ADMIRE_SEC && !this.keyboardShown) {
        // 持ち上げる演技がまだ読めていなければ、読み終わるまで作業台に置いたまま見せる
        this.keyboardShown = avatar.play("keyboard-show", {
          fade: 0.3,
          once: true,
        })
      }
      if (this.keyboardShown && avatar.has("keyboard-show") && avatar.progress("keyboard-show") >= KEYBOARD_GRAB_AT) {
        keyboard.grab()
      }
    }
    if (avatar.current() === "keyboard-show" && avatar.progress("keyboard-show") >= 1) {
      avatar.play("keyboard-hold", { fade: 0.25 })
    }
  }

  /** セクションの端から隣のセクションが入ってきているか。縦に長いセクションの中を読み進めるのは含めない */
  private keyboardSectionPlacement(): "settled" | "between" | "leaving" {
    const section = this.ctx.inputs.slots.get("keyboard")?.closest("section")
    if (!section) return "settled"
    const rect = section.getBoundingClientRect()
    const height = this.ctx.viewport.height
    const header = parseFloat(getComputedStyle(section).scrollMarginTop) || 0
    const intrusion = Math.max(rect.top - header, height - rect.bottom, 0) / height
    if (intrusion > KEYBOARD_LEAVE_INTRUSION) return "leaving"
    return intrusion < KEYBOARD_SETTLE_INTRUSION ? "settled" : "between"
  }

  /** 作業台を見下ろす寄りの構図。縦長の画面でも幅が収まる距離まで引く */
  private keyboardCloseUp(pose: CameraPose) {
    const keyboard = this.keyboard!
    const station = STATIONS.keyboard
    keyboard.center(pose.target)
    const { width, height } = this.ctx.viewport
    const widthRatio = width < height ? KEYBOARD_SCREEN_WIDTH_PORTRAIT : KEYBOARD_SCREEN_WIDTH
    const halfTan = Math.tan(THREE.MathUtils.degToRad(STAGE_FOV / 2)) * (width / height)
    pose.distance = KEYBOARD_FRAME_WIDTH / 2 / (halfTan * widthRatio)
    pose.pitch = KEYBOARD_CLOSE_PITCH
    pose.yaw = station.cameraYaw + Math.sin(keyboard.progress * Math.PI - Math.PI / 2) * KEYBOARD_ORBIT
    pose.anchor.set(0.5, 0.5)
  }

  // ---------------------------------------------------------------- helpers

  private placeAt(position: THREE.Vector3, yaw: number) {
    this.ctx.avatar.root.position.copy(position)
    this.yaw = yaw
    this.targetYaw = yaw
  }

  /** 立ち位置 at にいるアバターを、スロットの位置・大きさに収める構図 */
  private stationPose(id: StationId, pose: CameraPose, at: THREE.Vector3) {
    const station = STATIONS[id]
    const { metrics } = this.ctx.avatar
    const top = metrics.headTop + 0.06
    const bottom = {
      full: -0.06,
      knees: metrics.knee,
      thigh: metrics.hips - 0.22,
      // 両手で胸の前に持った物が主役。腰から上に寄せて、持ち物が小さくなりすぎないようにする
      waist: metrics.hips + 0.02,
    }[station.framing]
    const slot = this.ctx.inputs.slots.get(id)
    const rect = slot?.getBoundingClientRect()
    const { width, height } = this.ctx.viewport
    const ratio = rect && rect.height > 0 ? rect.height / height : 0.7

    pose.target.set(at.x, (top + bottom) / 2, at.z)
    pose.yaw = station.cameraYaw
    pose.pitch = CAMERA_PITCH
    pose.distance = distanceForFraming(top - bottom, ratio)
    if (rect && rect.width > 0) {
      pose.anchor.set((rect.left + rect.width / 2) / width, (rect.top + rect.height / 2) / height)
    } else {
      pose.anchor.set(0.5, 0.55)
    }
  }

  /** カメラ(目標位置)の方を向く */
  private faceCamera(immediate: boolean, goal: CameraPose = this.ctx.rig.goal) {
    const pos = this.ctx.avatar.root.position
    const camX = goal.target.x + Math.sin(goal.yaw) * goal.distance
    const camZ = goal.target.z + Math.cos(goal.yaw) * goal.distance
    const yaw = Math.atan2(camX - pos.x, camZ - pos.z)
    this.targetYaw = this.yaw + shortestAngle(yaw - this.yaw)
    if (immediate) this.yaw = this.targetYaw
  }

  dispose() {
    this.disposed = true
    this.ctx.scene.remove(this.burst.group)
    this.burst.dispose()
    this.panels?.dispose()
    this.keyboard?.dispose()
  }
}
