import * as THREE from "three"
import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { VRM, VRMExpressionPresetName, VRMHumanBoneName, VRMUtils } from "@pixiv/three-vrm"
import { createVRMAnimationClip, type VRMAnimation } from "@pixiv/three-vrm-animation"
import { fetchVrmAssetBuffer } from "@/components/vrm/fetchVrmAsset"
import { CLIP_URLS, type ClipName } from "@/components/vrm/vrmAssets"
import { FootLock } from "./footLock"

const HEAD_POINTER_YAW = 0.14 // rad
const HEAD_POINTER_PITCH = 0.08 // rad
const BLINK_DURATION_SEC = 0.16
const BLINK_MIN_INTERVAL_SEC = 2.5
const BLINK_MAX_INTERVAL_SEC = 6.5
const UPPER_ARM_DOWN = 1.15 // rad
const LOWER_ARM_BEND = 0.25 // rad
/** 足が床を滑るモーキャプのクリップ。足を IK で接地点に留める */
const FOOT_LOCK_CLIPS: ReadonlySet<ClipName> = new Set(["hero-idle"])
/**
 * hips の水平の揺れを縮める率。収録者の揺れ幅のままだと、揺れの端でアバターの脚が接地点まで
 * 届かず、IK が足を床から引き上げてしまう
 */
const HIPS_SWAY_SCALE: Partial<Record<ClipName, number>> = { "hero-idle": 0.5 }

/** 立ち姿勢でのボーン高さ(m、ルート基準)。カメラのフレーミングに使う */
export interface AvatarMetrics {
  headTop: number
  eye: number
  chest: number
  hips: number
  knee: number
}

interface ActionSlot {
  action: THREE.AnimationAction
  weight: number
  target: number
  /** 1秒あたりのウェイト変化量 */
  rate: number
}

export interface FadeOptions {
  /** 秒。0で即座に切り替える */
  fade?: number
  /** ワンショット(終端で静止)にする */
  once?: boolean
  timeScale?: number
  /** すでに再生中でも頭から再生し直す */
  restart?: boolean
}

function randomBlinkInterval(): number {
  return BLINK_MIN_INTERVAL_SEC + Math.random() * (BLINK_MAX_INTERVAL_SEC - BLINK_MIN_INTERVAL_SEC)
}

export class AvatarRig {
  /** 立ち位置と向きはこのグループで動かす(VRM0は vrm.scene 自体が180度回されているため) */
  readonly root = new THREE.Group()
  readonly metrics: AvatarMetrics
  readonly leftHand: THREE.Object3D | null
  readonly rightHand: THREE.Object3D | null
  /** 視線の先(ワールド座標)。毎フレーム呼び出し側が動かす */
  readonly lookTarget = new THREE.Object3D()
  readonly pointer = new THREE.Vector2()

  private readonly mixer: THREE.AnimationMixer
  private readonly clips = new Map<ClipName, THREE.AnimationClip>()
  private readonly pending = new Map<ClipName, Promise<void>>()
  private readonly slots = new Map<ClipName, ActionSlot>()
  private readonly headBone: THREE.Object3D | null
  private readonly headRest = new THREE.Quaternion()
  private readonly footLock: FootLock
  private readonly smoothedPointer = new THREE.Vector2()
  private readonly tmpEuler = new THREE.Euler()
  private readonly tmpQuat = new THREE.Quaternion()
  private blinkPhase = 0
  private blinkCooldown = randomBlinkInterval()

  private constructor(
    readonly vrm: VRM,
    private readonly loader: GLTFLoader,
  ) {
    VRMUtils.removeUnnecessaryVertices(vrm.scene)
    VRMUtils.combineSkeletons(vrm.scene)
    VRMUtils.combineMorphs(vrm)
    VRMUtils.rotateVRM0(vrm)
    vrm.scene.traverse((obj) => {
      // 歩いてカメラから離れたり画面端に寄ったりするたびに、スキンメッシュの
      // バウンディングスフィア(レスト姿勢基準)で誤ってカリングされるのを防ぐ
      obj.frustumCulled = false
    })
    this.root.add(vrm.scene)

    const humanoid = vrm.humanoid
    const bone = (name: VRMHumanBoneName) => humanoid.getNormalizedBoneNode(name)
    this.headBone = bone(VRMHumanBoneName.Head)
    this.leftHand = humanoid.getRawBoneNode(VRMHumanBoneName.LeftHand)
    this.rightHand = humanoid.getRawBoneNode(VRMHumanBoneName.RightHand)

    // クリップを1つも持たない静止表示(reduced-motion)でも腕が真横に伸びないようにする
    const leftUpperArm = bone(VRMHumanBoneName.LeftUpperArm)
    const rightUpperArm = bone(VRMHumanBoneName.RightUpperArm)
    const leftLowerArm = bone(VRMHumanBoneName.LeftLowerArm)
    const rightLowerArm = bone(VRMHumanBoneName.RightLowerArm)
    if (leftUpperArm) leftUpperArm.rotation.z = UPPER_ARM_DOWN
    if (rightUpperArm) rightUpperArm.rotation.z = -UPPER_ARM_DOWN
    if (leftLowerArm) leftLowerArm.rotation.z = LOWER_ARM_BEND
    if (rightLowerArm) rightLowerArm.rotation.z = -LOWER_ARM_BEND
    if (this.headBone) this.headRest.copy(this.headBone.quaternion)

    vrm.scene.updateMatrixWorld(true)
    const y = (name: VRMHumanBoneName, fallback: number) => {
      const node = humanoid.getRawBoneNode(name)
      return node ? node.getWorldPosition(new THREE.Vector3()).y : fallback
    }
    const head = y(VRMHumanBoneName.Head, 1.4)
    this.metrics = {
      headTop: head + 0.24,
      eye: head + 0.07,
      chest: y(VRMHumanBoneName.UpperChest, y(VRMHumanBoneName.Chest, head - 0.3)),
      hips: y(VRMHumanBoneName.Hips, head * 0.62),
      knee: y(VRMHumanBoneName.LeftLowerLeg, head * 0.33),
    }

    if (vrm.lookAt) vrm.lookAt.target = this.lookTarget
    this.footLock = new FootLock(humanoid, this.root)
    this.mixer = new THREE.AnimationMixer(vrm.scene)
    vrm.expressionManager?.setValue(VRMExpressionPresetName.Happy, 0.6)
  }

  static async load(
    loader: GLTFLoader,
    modelUrl: string,
    onProgress?: (loadedBytes: number) => void,
  ): Promise<AvatarRig> {
    // loadAsync ではなく parseAsync にするのは、取得を fetchVrmAssetBuffer で共有し、
    // 進捗を受け取るため
    const gltf = await loader.parseAsync(
      await fetchVrmAssetBuffer(modelUrl, onProgress),
      THREE.LoaderUtils.extractUrlBase(modelUrl),
    )
    const vrm = gltf.userData.vrm as VRM | undefined
    if (!vrm) throw new Error("Loaded glTF does not contain VRM extension data")
    return new AvatarRig(vrm, loader)
  }

  /** 失敗したクリップは無視する(その演技だけ待機姿勢のまま進む) */
  ensureClips(names: ClipName[]): Promise<void> {
    return Promise.all(
      names.map((name) => {
        if (this.clips.has(name)) return Promise.resolve()
        let promise = this.pending.get(name)
        if (!promise) {
          promise = this.loadClip(name).catch((error: unknown) => {
            console.info(`[stage] ${CLIP_URLS[name]} を読み込めませんでした。`, error)
          })
          this.pending.set(name, promise)
        }
        return promise
      }),
    ).then(() => undefined)
  }

  private async loadClip(name: ClipName): Promise<void> {
    const url = CLIP_URLS[name]
    const gltf = await this.loader.parseAsync(
      await fetchVrmAssetBuffer(url),
      THREE.LoaderUtils.extractUrlBase(url),
    )
    const animation = (gltf.userData.vrmAnimations as VRMAnimation[] | undefined)?.[0]
    if (!animation) throw new Error(`${url} has no VRM animation`)
    const clip = createVRMAnimationClip(animation, this.vrm)
    // 収録時の立ち位置のずれ(先頭フレームのhipsの水平位置)だけを除く。残すとクロスフェードの
    // たびに体が横に滑って見える。揺れそのものまで消すと、腰が止まったまま脚だけが振れて
    // 足が床を滑る(モーキャプの待機モーション)
    const sway = HIPS_SWAY_SCALE[name] ?? 1
    for (const track of clip.tracks) {
      if (!track.name.endsWith(".position")) continue
      const values = track.values
      const first = [values[0], values[2]]
      for (let i = 0; i < values.length; i += 3) {
        values[i] = (values[i] - first[0]) * sway
        values[i + 2] = (values[i + 2] - first[1]) * sway
      }
    }
    this.clips.set(name, clip)
  }

  has(name: ClipName): boolean {
    return this.clips.has(name)
  }

  duration(name: ClipName): number {
    return this.clips.get(name)?.duration ?? 0
  }

  /** name のクリップへ fade 秒でクロスフェードする。未ロードなら何もしない */
  play(name: ClipName, { fade = 0.3, once = false, timeScale = 1, restart = false }: FadeOptions = {}): boolean {
    const clip = this.clips.get(name)
    if (!clip) return false

    let slot = this.slots.get(name)
    if (!slot) {
      const action = this.mixer.clipAction(clip)
      slot = { action, weight: 0, target: 0, rate: 1 }
      this.slots.set(name, slot)
    }
    const { action } = slot
    action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity)
    action.clampWhenFinished = once
    action.timeScale = timeScale
    // まだ見えている(フェードアウト中の)クリップを頭に戻すと、姿勢が1フレームで飛ぶ
    if (restart || slot.weight === 0 || !action.isRunning()) {
      action.reset()
      action.play()
    }

    const rate = fade > 0 ? 1 / fade : Infinity
    for (const [other, s] of this.slots) {
      s.target = other === name ? 1 : 0
      s.rate = rate
    }
    return true
  }

  /** 笑顔の強さ(0〜1)。普段は 0.6 */
  setSmile(weight: number) {
    this.vrm.expressionManager?.setValue(VRMExpressionPresetName.Happy, weight)
  }

  /**
   * 揺れもの(髪・服)を、今の姿勢で止まっている状態に戻す。立ち位置を一瞬で移した直後に呼ぶ。
   * 呼ばないと、前の位置に残った揺れの先端へ引っ張られて前髪が大きく乱れる
   */
  settleSprings() {
    this.root.updateMatrixWorld(true)
    this.vrm.springBoneManager?.reset()
  }

  setTimeScale(name: ClipName, timeScale: number) {
    const slot = this.slots.get(name)
    if (slot) slot.action.timeScale = timeScale
  }

  /** 現在いちばん重いクリップ名 */
  current(): ClipName | null {
    let best: ClipName | null = null
    let bestTarget = 0
    for (const [name, slot] of this.slots) {
      if (slot.target > bestTarget) {
        best = name
        bestTarget = slot.target
      }
    }
    return best
  }

  /** ワンショット再生の進行度(0〜1) */
  progress(name: ClipName): number {
    const slot = this.slots.get(name)
    const clip = this.clips.get(name)
    if (!slot || !clip || clip.duration === 0) return 0
    return Math.min(slot.action.time / clip.duration, 1)
  }

  update(delta: number) {
    let total = 0
    let footLockWeight = 0
    for (const [name, slot] of this.slots) {
      if (slot.weight !== slot.target) {
        const step = slot.rate === Infinity ? 1 : slot.rate * delta
        slot.weight =
          slot.weight < slot.target
            ? Math.min(slot.weight + step, slot.target)
            : Math.max(slot.weight - step, slot.target)
      }
      total += slot.weight
      if (FOOT_LOCK_CLIPS.has(name)) footLockWeight += slot.weight
    }
    // 合計が1未満だと、three.js は不足分をバインドポーズ(Tポーズ)で埋めてしまう。
    // 演技を途中で切り替えてフェードが重なった時に腕が一瞬広がるのを防ぐため正規化する
    for (const slot of this.slots.values()) {
      slot.action.setEffectiveWeight(total > 0 ? slot.weight / total : 0)
      if (slot.weight === 0 && slot.target === 0 && slot.action.isRunning()) slot.action.stop()
    }

    // ミキサーの前に頭をレストへ戻しておく。頭のトラックを持たないクリップでは
    // mixer.update() が頭に触れないため、下の乗算が毎フレーム積み重なって頭が
    // 回り続けてしまう
    if (this.headBone) this.headBone.quaternion.copy(this.headRest)
    this.mixer.update(delta)
    // 留めるのは待機モーションが主役の間だけ。クロスフェードの後半まで留めると、歩き出した脚を
    // 接地点に引き戻して膝が1フレームで跳ねる
    this.footLock.apply(THREE.MathUtils.smoothstep(total > 0 ? footLockWeight / total : 0, 0.6, 1), delta)
    this.updateHeadFollow(delta)
    this.updateBlink(delta)
    this.vrm.update(delta)
  }

  private updateHeadFollow(delta: number) {
    // 線形lerpだとフレームレートで追従速度が変わるため、指数減衰にする
    const smoothing = 1 - Math.exp(-6 * delta)
    this.smoothedPointer.x += (this.pointer.x - this.smoothedPointer.x) * smoothing
    this.smoothedPointer.y += (this.pointer.y - this.smoothedPointer.y) * smoothing
    if (!this.headBone) return
    this.tmpEuler.set(-this.smoothedPointer.y * HEAD_POINTER_PITCH, this.smoothedPointer.x * HEAD_POINTER_YAW, 0)
    this.headBone.quaternion.multiply(this.tmpQuat.setFromEuler(this.tmpEuler))
  }

  private updateBlink(delta: number) {
    const expressions = this.vrm.expressionManager
    if (!expressions) return
    if (this.blinkPhase > 0) {
      this.blinkPhase += delta
      const t = this.blinkPhase / BLINK_DURATION_SEC
      if (t >= 1) {
        expressions.setValue(VRMExpressionPresetName.Blink, 0)
        this.blinkPhase = 0
        this.blinkCooldown = randomBlinkInterval()
      } else {
        expressions.setValue(VRMExpressionPresetName.Blink, Math.sin(Math.PI * t))
      }
    } else {
      this.blinkCooldown -= delta
      if (this.blinkCooldown <= 0) this.blinkPhase = 1e-4
    }
  }

  /** 両手のうち高い方の手の位置(ワールド)。幕の裾を手に追従させるのに使う */
  upperHandPosition(target: THREE.Vector3): THREE.Vector3 {
    const left = this.leftHand?.getWorldPosition(new THREE.Vector3())
    const right = this.rightHand?.getWorldPosition(new THREE.Vector3())
    if (left && right) return target.copy(left.y > right.y ? left : right)
    return target.copy(left ?? right ?? this.root.position)
  }

  handsMidpoint(target: THREE.Vector3): THREE.Vector3 {
    const left = this.leftHand?.getWorldPosition(new THREE.Vector3())
    const right = this.rightHand?.getWorldPosition(new THREE.Vector3())
    if (left && right) return target.copy(left).add(right).multiplyScalar(0.5)
    return target.copy(this.root.position).setY(this.metrics.chest)
  }

  dispose() {
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.vrm.scene)
    VRMUtils.deepDispose(this.vrm.scene)
  }
}
