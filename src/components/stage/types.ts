export type StationId = "hero" | "about" | "products" | "tech" | "outro"

/** "live": 演出あり / "still": reduced-motion。Heroの静止した1枚だけを描く */
export type StageMode = "live" | "still"

/** 3D側から幕(DOM)を操作する窓口 */
export interface CurtainBridge {
  /** 0〜1 */
  setProgress(ratio: number): void
  /** 裾の位置(px、画面上端から)。null で全面を覆う位置に戻す */
  setHem(px: number | null): void
  /** 3Dを待たずに幕を上げきる(スキップ・タイムアウト・読込失敗時) */
  liftAway(): void
  /** 幕がまだ降りていて、3Dに引き継げる状態か */
  isWaiting(): boolean
  /** 降りきるまで待つ(降りている途中で持ち上げ始めると裾が飛ぶため) */
  whenDown(): Promise<void>
}

/** DOMから3D側へ渡す、毎フレーム読まれる入力。React の再レンダーを起こさないよう ref で渡す */
export interface StageInputs {
  slots: Map<StationId, HTMLElement>
  /** Products ショーケースで表示中のプロダクト番号 */
  productStep: { current: number }
  /** Products ショーケースのサムネイル枠(3Dパネルの着地先) */
  productDock: { current: HTMLElement | null }
  /** Tech Stack のカテゴリが切り替わるたびに増えるカウンタ */
  techToken: { current: number }
  productThumbnails: string[]
}

export interface StageOptions {
  canvas: HTMLCanvasElement
  mode: StageMode
  playIntro: boolean
  modelBytes: number
  inputs: StageInputs
  curtain: CurtainBridge | null
  onReady: () => void
  onIntroDone: () => void
}

export interface StageHandle {
  /** 演出を飛ばして現在のセクションの立ち位置へ移す(スクロール・キー操作時) */
  skipIntro: () => void
  dispose: () => void
}
