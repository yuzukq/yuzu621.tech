import * as THREE from "three"

export const STAGE_FOV = 35

/** 注視点まわりの極座標でカメラ位置を表す */
export interface CameraPose {
  /** 注視点(ワールド) */
  target: THREE.Vector3
  /** 注視点から見たカメラの水平方位(rad、0で+Z側) */
  yaw: number
  /** 見下ろし角(rad、正でカメラが注視点より上) */
  pitch: number
  distance: number
  /** 注視点を画面のどこに置くか(0〜1、左上原点) */
  anchor: THREE.Vector2
}

export function createPose(): CameraPose {
  return { target: new THREE.Vector3(), yaw: 0, pitch: 0, distance: 3, anchor: new THREE.Vector2(0.5, 0.5) }
}

export function copyPose(to: CameraPose, from: CameraPose) {
  to.target.copy(from.target)
  to.yaw = from.yaw
  to.pitch = from.pitch
  to.distance = from.distance
  to.anchor.copy(from.anchor)
}

/**
 * 高さ frameHeight(m)の範囲が、画面高さの screenRatio を占める距離。
 * スロット要素の高さに合わせてアバターの大きさを決めるのに使う
 */
export function distanceForFraming(frameHeight: number, screenRatio: number): number {
  const halfTan = Math.tan(THREE.MathUtils.degToRad(STAGE_FOV / 2))
  return frameHeight / (2 * halfTan * Math.max(screenRatio, 0.05))
}

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(STAGE_FOV, 1, 0.05, 80)
  /** 目標値。毎フレーム current がここへ減衰しながら近づく */
  readonly goal = createPose()
  readonly current = createPose()
  /** 大きいほど速く追従する(1/秒) */
  followRate = 4
  targetRate = 6
  private readonly offset = new THREE.Vector3()

  /** 補間せず目標の構図へ移す。投影(幕の裾の計算)にすぐ使えるよう行列まで更新する */
  snap() {
    copyPose(this.current, this.goal)
    this.apply()
  }

  update(delta: number) {
    const k = 1 - Math.exp(-this.followRate * delta)
    const kt = 1 - Math.exp(-this.targetRate * delta)
    const c = this.current
    const g = this.goal
    c.target.lerp(g.target, kt)
    c.yaw += shortestAngle(g.yaw - c.yaw) * k
    c.pitch += (g.pitch - c.pitch) * k
    c.distance += (g.distance - c.distance) * k
    c.anchor.lerp(g.anchor, k)
    this.apply()
  }

  apply() {
    const c = this.current
    const cosPitch = Math.cos(c.pitch)
    this.offset.set(Math.sin(c.yaw) * cosPitch, Math.sin(c.pitch), Math.cos(c.yaw) * cosPitch)
    this.camera.position.copy(c.target).addScaledVector(this.offset, c.distance)
    this.camera.lookAt(c.target)
    this.camera.updateProjectionMatrix()
    // レンズシフト: 注視点をカメラを回さずに画面上の anchor へずらす。回転で寄せると
    // 体が斜めに歪んで見え、またスロット位置に正確に合わない
    const m = this.camera.projectionMatrix.elements
    m[8] = -(c.anchor.x * 2 - 1)
    m[9] = c.anchor.y * 2 - 1
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert()
    this.camera.updateMatrixWorld()
  }

  setAspect(aspect: number) {
    this.camera.aspect = aspect
  }

  /** ワールド座標 → 画面座標(px、左上原点) */
  project(world: THREE.Vector3, width: number, height: number, out: THREE.Vector2): THREE.Vector2 {
    const v = world.clone().project(this.camera)
    return out.set(((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height)
  }

  /**
   * 画面上の矩形(px)を、カメラ前方 depth(m) の平面上に置いたときの中心とサイズ
   * (幅・高さ m)。DOMの枠に3Dのパネルをぴったり重ねるのに使う
   */
  rectToWorld(rect: DOMRect, viewW: number, viewH: number, depth: number, center: THREE.Vector3, size: THREE.Vector2) {
    const toWorld = (px: number, py: number) => {
      const ndc = new THREE.Vector3((px / viewW) * 2 - 1, 1 - (py / viewH) * 2, 0.5).unproject(this.camera)
      const dir = ndc.sub(this.camera.position).normalize()
      const forward = this.camera.getWorldDirection(new THREE.Vector3())
      return this.camera.position.clone().addScaledVector(dir, depth / dir.dot(forward))
    }
    const tl = toWorld(rect.left, rect.top)
    const br = toWorld(rect.right, rect.bottom)
    const tr = toWorld(rect.right, rect.top)
    center.copy(tl).add(br).multiplyScalar(0.5)
    size.set(tl.distanceTo(tr), tr.distanceTo(br))
  }
}

export function shortestAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}
