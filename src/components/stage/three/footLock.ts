import * as THREE from "three"
import { VRMHumanBoneName, type VRMHumanoid } from "@pixiv/three-vrm"

// 接地点は、留め始めてからの足の位置の平均。この時間を過ぎたら指数平均に切り替え、
// 揺れには付いていかず、立ち位置の変化(体の向き直し等)にはゆっくり追いつくようにする
const ANCHOR_TAU_SEC = 5
const IK_ITERATIONS = 2
const KNEE_AXIS = new THREE.Vector3(1, 0, 0)

interface Leg {
  upper: THREE.Object3D
  lower: THREE.Object3D
  foot: THREE.Object3D
  /** 接地点(ルート基準。水平成分だけ使う) */
  anchor: THREE.Vector3
  /** 留め始めてからの秒数。0 なら留めていない */
  anchoredSec: number
}

/**
 * 足を床に留める2ボーンIK。モーキャプの待機モーションは収録者とアバターの脚の長さ・比率の
 * 違いで、腰の揺れに対して足が床を横滑りする。足首の水平位置を接地点へ寄せ、
 * 膝の曲げと腿の向きで辻褄を合わせる。足裏の向きはクリップのまま保つ
 */
export class FootLock {
  private readonly legs: Leg[]
  private readonly a = new THREE.Vector3()
  private readonly b = new THREE.Vector3()
  private readonly c = new THREE.Vector3()
  private readonly goal = new THREE.Vector3()
  private readonly toGoal = new THREE.Vector3()
  private readonly local = new THREE.Vector3()
  private readonly toHip = new THREE.Vector3()
  private readonly toFoot = new THREE.Vector3()
  private readonly footQ = new THREE.Quaternion()
  private readonly q = new THREE.Quaternion()
  private readonly parentQ = new THREE.Quaternion()
  private readonly boneQ = new THREE.Quaternion()

  constructor(
    humanoid: VRMHumanoid,
    private readonly root: THREE.Object3D,
  ) {
    const bone = (name: VRMHumanBoneName) => humanoid.getNormalizedBoneNode(name)
    const sides = [
      [VRMHumanBoneName.LeftUpperLeg, VRMHumanBoneName.LeftLowerLeg, VRMHumanBoneName.LeftFoot],
      [VRMHumanBoneName.RightUpperLeg, VRMHumanBoneName.RightLowerLeg, VRMHumanBoneName.RightFoot],
    ] as const
    this.legs = sides.flatMap(([u, l, f]) => {
      const upper = bone(u)
      const lower = bone(l)
      const foot = bone(f)
      return upper && lower && foot ? [{ upper, lower, foot, anchor: new THREE.Vector3(), anchoredSec: 0 }] : []
    })
  }

  /** weight は足を留めるクリップの、ブレンド後のウェイト(0〜1) */
  apply(weight: number, delta: number) {
    if (weight <= 0) {
      for (const leg of this.legs) leg.anchoredSec = 0
      return
    }
    this.root.updateMatrixWorld(true)
    for (const leg of this.legs) {
      this.root.worldToLocal(leg.foot.getWorldPosition(this.local))
      if (leg.anchoredSec === 0) leg.anchor.copy(this.local)
      leg.anchoredSec += delta
      const follow = Math.max(delta / Math.max(leg.anchoredSec, 1e-6), 1 - Math.exp(-delta / ANCHOR_TAU_SEC))
      leg.anchor.x += (this.local.x - leg.anchor.x) * follow
      leg.anchor.z += (this.local.z - leg.anchor.z) * follow
      this.goal.set(
        THREE.MathUtils.lerp(this.local.x, leg.anchor.x, weight),
        this.local.y,
        THREE.MathUtils.lerp(this.local.z, leg.anchor.z, weight),
      )
      this.root.localToWorld(this.goal)
      this.solve(leg, this.goal)
    }
  }

  private solve({ upper, lower, foot }: Leg, goal: THREE.Vector3) {
    foot.getWorldQuaternion(this.footQ)
    for (let i = 0; i < IK_ITERATIONS; i++) {
      upper.getWorldPosition(this.a)
      lower.getWorldPosition(this.b)
      foot.getWorldPosition(this.c)
      const thigh = this.a.distanceTo(this.b)
      const shin = this.b.distanceTo(this.c)
      const reach = THREE.MathUtils.clamp(this.a.distanceTo(goal), Math.abs(thigh - shin) + 1e-4, thigh + shin - 1e-4)
      const current = this.toHip.copy(this.a).sub(this.b).angleTo(this.toFoot.copy(this.c).sub(this.b))
      const wanted = Math.acos(
        THREE.MathUtils.clamp((thigh * thigh + shin * shin - reach * reach) / (2 * thigh * shin), -1, 1),
      )
      // 膝は lowerLeg のローカルX軸まわりの蝶番(正で曲がる)
      lower.quaternion.multiply(this.q.setFromAxisAngle(KNEE_AXIS, current - wanted))
      lower.updateMatrixWorld(true)

      foot.getWorldPosition(this.c)
      this.c.sub(this.a).normalize()
      this.toGoal.copy(goal).sub(this.a).normalize()
      this.q.setFromUnitVectors(this.c, this.toGoal)
      if (upper.parent) upper.parent.getWorldQuaternion(this.parentQ)
      else this.parentQ.identity()
      upper.getWorldQuaternion(this.boneQ)
      upper.quaternion.copy(this.parentQ.invert().multiply(this.q.multiply(this.boneQ)))
      upper.updateMatrixWorld(true)
    }
    lower.getWorldQuaternion(this.boneQ)
    foot.quaternion.copy(this.boneQ.invert().multiply(this.footQ))
  }
}
