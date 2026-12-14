import * as THREE from "three"

/**
 * 立ち位置は真上から見て円の上に並ぶ。入口(幕を上げる位置)から時計回りに 60° ずつ、
 * Hero → Keyboard → Products → Tech Stack → Outro と進み、Outro の先は入口へ戻って輪が閉じる。
 * カメラは円の内側から外を向いて撮る(背景は虚空と地平線、パネルは円の外側に並ぶ)
 */
export const RING_RADIUS = 6.5 // m。assets/world/build_world.py の RING_RADIUS と合わせる
export const RING_STOPS = 6
export const RING_STEP = (Math.PI * 2) / RING_STOPS
/** 入口が原点に来るように、円の中心は入口のカメラ側(+Z)に置く */
export const RING_CENTER = new THREE.Vector3(0, 0, RING_RADIUS)

/** 円周上の角度 theta(rad、入口が 0)の位置 */
export function ringPoint(theta: number, out = new THREE.Vector3()) {
  return out.set(RING_CENTER.x + RING_RADIUS * Math.sin(theta), 0, RING_CENTER.z - RING_RADIUS * Math.cos(theta))
}

/** 円周上の角度 theta の立ち位置を、円の中心の側から撮るカメラの方位 */
export function ringYaw(theta: number) {
  return -theta
}
