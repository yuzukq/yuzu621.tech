import * as THREE from "three"
import { KEYBOARD_CLIPS, OUTRO_CLIPS, PRODUCTS_CLIPS, TECH_STACK_CLIPS } from "@/components/vrm/vrmAssets"
import type { CurtainBridge, IntroKind, StageInputs, StationId } from "../types"
import type { AvatarRig } from "./avatarRig"
import { CameraRig, STAGE_FOV, distanceForFraming, shortestAngle, type CameraPose } from "./cameraRig"
import { whenIdleAfter } from "./idle"
import type { HeldHands, KeyboardShowcase } from "./keyboardShowcase"
import { ProductPanels, type PanelTargets } from "./productPanels"

type Framing = "full" | "knees" | "thigh" | "waist"

interface Station {
  position: THREE.Vector3
  /** カメラの方位(rad)。立ち位置ごとに少しずつ変えて、移動したことを背景の見え方で伝える */
  cameraYaw: number
  framing: Framing
}

// 横一列に並べると、移動が画面の横スライドにしか見えない
const STATIONS: Record<StationId, Station> = {
  hero: {
    position: new THREE.Vector3(0, 0, -3.2),
    cameraYaw: 0.1,
    framing: "knees",
  },
  keyboard: {
    position: new THREE.Vector3(-1.7, 0, -5.9),
    cameraYaw: -0.16,
    framing: "waist",
  },
  products: {
    position: new THREE.Vector3(2.2, 0, -8.6),
    cameraYaw: 0.18,
    framing: "thigh",
  },
  tech: {
    position: new THREE.Vector3(-1.8, 0, -11.6),
    cameraYaw: -0.12,
    framing: "thigh",
  },
  outro: {
    position: new THREE.Vector3(0, 0, -14.2),
    cameraYaw: 0,
    framing: "full",
  },
}
const INTRO_START = new THREE.Vector3(0, 0, 0)
// 手前に置くと立ち姿にパネルが重なって見える
const SHELF_OFFSET = new THREE.Vector3(0, 0, -2.6)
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
  STATIONS.products.position.clone().add(SHELF_OFFSET),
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
const WALK_SPEED = 0.95 // m/s。walk.vrma の歩幅とテンポに合わせた値
// 幕が上がった後、Hero の立ち位置へ向かう歩き。見ている人は文字が出るのを待っているので、
// 普段より少し急がせる(歩幅のテンポも同じ比率で上げ、足が滑らないようにする)
const INTRO_WALK_SPEED = 1.3
// 移動中もコンテンツは表示されている。歩き終わるのを待たせるとセクションが見づらくなる
const MAX_TRAVEL_SEC = 1.3
// 歩幅に合わせて足を速めるが、これ以上はバタバタして見えるので多少の滑りを許す
const MAX_WALK_TIME_SCALE = 2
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

type Phase =
  | { kind: "intro"; t: number; fired: Set<string> }
  | { kind: "lift"; id: StationId; t: number }
  | { kind: "travel"; to: StationId; speed: number }
  | { kind: "station"; id: StationId; t: number }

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
  private readonly tmp = new THREE.Vector3()
  private readonly tmp2 = new THREE.Vector2()
  private readonly yAxis = new THREE.Vector3(0, 1, 0)

  constructor(
    private readonly ctx: DirectorContext,
    intro: IntroKind,
  ) {
    this.lastTechToken = ctx.inputs.techToken.current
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
    if (this.phase.kind !== "intro" && this.phase.kind !== "lift") return
    this.releaseCurtain()
    const id = this.activeStation() ?? "hero"
    this.placeAt(STATIONS[id].position, this.yaw)
    this.phase = { kind: "station", id, t: 0 }
    this.arrive(id)
    this.stationPose(id, this.ctx.rig.goal, STATIONS[id].position)
    this.faceCamera(true)
    this.ctx.rig.followRate = 4
    this.ctx.rig.snap()
    this.finishIntro()
  }

  update(delta: number, elapsed: number) {
    const { avatar } = this.ctx

    if (this.phase.kind === "intro") {
      this.updateIntro(delta)
    } else if (this.phase.kind === "lift") {
      this.updateLift(delta)
    } else {
      this.updateStations(delta)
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

    if (this.panels) {
      // 棚は Products にいる間(と向かっている間)だけ見せる。他のセクションでは背景の奥に
      // サムネイルがちらついて、手前のテキストの邪魔になる
      const atProducts =
        (this.phase.kind === "station" && this.phase.id === "products") ||
        (this.phase.kind === "travel" && this.phase.to === "products")
      this.panels.group.visible = atProducts
      this.updatePanelTargets()
      this.panels.update(delta, elapsed, this.panelTargets)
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
    const turnStart = greetStart + greet - 0.3
    const turnSec = 0.9
    const walkStart = turnStart + turnSec * 0.6
    const walkDistance = INTRO_START.distanceTo(STATIONS.hero.position)
    const walkSec = walkDistance / INTRO_WALK_SPEED
    const turnBackStart = walkStart + walkSec
    const poseStart = turnBackStart + 0.7
    const revealAt = poseStart + 0.9
    const endAt = poseStart + 2.4

    if (this.curtainAttached) this.trackCurtain(t > lift + 0.3, 1, t > HEM_WATCH_AFTER_SEC)

    if (t >= greetStart) {
      once("greet", () => avatar.play("greet-near", { fade: 0.35, once: true }))
      const k = smooth((t - greetStart) / 1.2)
      rig.goal.distance = this.closeUpDistance(1.15 - 0.15 * k)
    }

    if (t >= turnStart) {
      once("turn", () => {
        avatar.play("walk", { fade: 0.3, timeScale: 0.8 })
        this.targetYaw = Math.PI
        rig.followRate = 2.2
      })
      const k = smooth((t - turnStart) / 1.4)
      rig.goal.distance = this.closeUpDistance(1.0 + 1.3 * k)
      rig.goal.target.y = THREE.MathUtils.lerp(avatar.metrics.eye - 0.12, avatar.metrics.chest, k)
    }

    if (t >= walkStart && t < turnBackStart) {
      once("walk", () => avatar.setTimeScale("walk", INTRO_WALK_SPEED / WALK_SPEED))
      const k = (t - walkStart) / walkSec
      avatar.root.position.lerpVectors(INTRO_START, STATIONS.hero.position, k)
      // カメラごと追うと、奥へ遠ざかっていく様子が見えなくなる
      rig.goal.target.x = avatar.root.position.x
      rig.goal.target.z = avatar.root.position.z
      rig.goal.distance = this.closeUpDistance(2.3) + walkDistance * k
    }

    if (t >= turnBackStart) {
      once("turnBack", () => {
        avatar.root.position.copy(STATIONS.hero.position)
        this.targetYaw = Math.PI * 2
        avatar.setTimeScale("walk", 0.7)
      })
    }

    if (t >= poseStart) {
      once("pose", () => {
        avatar.play("v-sign", { fade: 0.3, once: true })
        rig.followRate = 1.6
        this.stationPose("hero", rig.goal, STATIONS.hero.position)
        this.yaw = this.yaw % (Math.PI * 2)
        this.faceCamera(false)
      })
    }

    if (t >= revealAt) once("reveal", () => this.finishIntro())

    if (t >= endAt) {
      rig.followRate = 4
      this.phase = { kind: "station", id: "hero", t: 2 }
    }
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

  private updateStations(delta: number) {
    const phase = this.phase as Extract<Phase, { kind: "travel" | "station" }>
    const { avatar, rig } = this.ctx
    const active = this.activeStation()
    this.ctx.setVisible(active !== null)

    const current = phase.kind === "travel" ? phase.to : phase.id
    if (active && active !== current) {
      if (this.hidden) this.teleport(active)
      else this.startTravel(active)
    }
    this.hidden = active === null

    if (this.phase.kind === "travel") {
      const travel = this.phase
      const dest = STATIONS[travel.to].position
      const pos = avatar.root.position
      const remaining = this.tmp.copy(dest).sub(pos).setY(0)
      const dist = remaining.length()
      const step = travel.speed * delta
      if (dist <= step || active === null) {
        pos.copy(dest)
        this.phase = { kind: "station", id: travel.to, t: 0 }
        this.arrive(travel.to)
      } else {
        pos.addScaledVector(remaining.normalize(), step)
        this.targetYaw = Math.atan2(remaining.x, remaining.z)
      }
      this.stationPose(travel.to, rig.goal, pos)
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

  /** 誰も見ていない間に移動した場合は、歩かせずにその場へ立たせる */
  private teleport(to: StationId) {
    this.leaveKeyboard()
    this.placeAt(STATIONS[to].position, this.yaw)
    this.phase = { kind: "station", id: to, t: 0 }
    this.panels?.returnAll()
    this.productIndex = -1
    this.arrive(to)
    this.stationPose(to, this.ctx.rig.goal, STATIONS[to].position)
    this.faceCamera(true)
    this.ctx.rig.snap()
  }

  private startTravel(to: StationId) {
    const { avatar } = this.ctx
    const dist = avatar.root.position.distanceTo(STATIONS[to].position)
    const speed = Math.max(WALK_SPEED, dist / MAX_TRAVEL_SEC)
    this.leaveKeyboard()
    this.phase = { kind: "travel", to, speed }
    avatar.play("walk", {
      fade: 0.25,
      timeScale: Math.min(speed / WALK_SPEED, MAX_WALK_TIME_SCALE),
    })
    this.panels?.returnAll()
    this.productPhase = "rest"
    this.productIndex = -1
    this.preload(to)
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
        const shelf = STATIONS.products.position.clone().add(SHELF_OFFSET)
        this.panels = new ProductPanels(this.ctx.inputs.productThumbnails, shelf, 0)
        this.ctx.scene.add(this.panels.group)
      }
    }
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
  private faceCamera(immediate: boolean) {
    const goal = this.ctx.rig.goal
    const pos = this.ctx.avatar.root.position
    const camX = goal.target.x + Math.sin(goal.yaw) * goal.distance
    const camZ = goal.target.z + Math.cos(goal.yaw) * goal.distance
    const yaw = Math.atan2(camX - pos.x, camZ - pos.z)
    this.targetYaw = this.yaw + shortestAngle(yaw - this.yaw)
    if (immediate) this.yaw = this.targetYaw
  }

  dispose() {
    this.disposed = true
    this.panels?.dispose()
    this.keyboard?.dispose()
  }
}
