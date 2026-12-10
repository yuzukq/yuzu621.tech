export const AVATAR_MODEL_URL = "/models/avatar.vrm"

export type ClipName =
  | "curtain-lift"
  | "greet-near"
  | "greet-wave"
  | "walk"
  | "v-sign"
  | "hero-idle"
  | "carry-hold"
  | "present-push"
  | "tech-idle"
  | "present-card"
  | "keyboard-show"
  | "keyboard-hold"

export const CLIP_URLS: Record<ClipName, string> = {
  "curtain-lift": "/models/curtain-lift.vrma",
  "greet-near": "/models/greet-near.vrma",
  "greet-wave": "/models/greet-wave.vrma",
  walk: "/models/walk.vrma",
  "v-sign": "/models/v-sign.vrma",
  "hero-idle": "/models/loop_verse.vrma",
  "carry-hold": "/models/carry-hold.vrma",
  "present-push": "/models/present-push.vrma",
  "tech-idle": "/models/tech-idle.vrma",
  "present-card": "/models/present-card.vrma",
  "keyboard-show": "/models/keyboard-show.vrma",
  "keyboard-hold": "/models/keyboard-hold.vrma",
}

// セクションに近づくまで取得しないクリップ群。ファーストビューの演出に要るものだけを
// モデルと一緒に先に読む
export const INTRO_CLIPS: ClipName[] = ["curtain-lift", "greet-near", "walk", "v-sign", "hero-idle"]
export const PRODUCTS_CLIPS: ClipName[] = ["carry-hold", "present-push"]
export const TECH_STACK_CLIPS: ClipName[] = ["tech-idle", "present-card"]
export const KEYBOARD_CLIPS: ClipName[] = ["keyboard-show", "keyboard-hold"]
export const OUTRO_CLIPS: ClipName[] = ["greet-wave"]
