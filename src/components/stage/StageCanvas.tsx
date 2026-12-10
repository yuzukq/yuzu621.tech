"use client"

import { useEffect, useRef, useState, type RefObject } from "react"
import { runWhenIdleAfterLoad } from "@/components/vrm/runWhenIdleAfterLoad"
import type { CurtainBridge, IntroKind, StageHandle, StageInputs, StageMode } from "./types"

interface StageCanvasProps {
  mode: StageMode
  intro: Exclude<IntroKind, "none">
  modelBytes: number
  inputs: StageInputs
  curtainRef: RefObject<CurtainBridge | null>
  stageRef: RefObject<StageHandle | null>
  /** setState由来の安定した関数を渡す(effectの依存配列を汚さないため) */
  onReady: (ready: boolean) => void
  onIntroDone: () => void
  onFail: () => void
}

// ページ全体の背後に1枚だけ置く3Dの舞台。アバターは各セクションのスロット要素の位置に
// 立つよう、カメラ側で構図を合わせる(canvas自体は動かさない)
export default function StageCanvas({
  mode,
  intro,
  modelBytes,
  inputs,
  curtainRef,
  stageRef,
  onReady,
  onIntroDone,
  onFail,
}: StageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let cancelled = false
    let handle: StageHandle | undefined

    const init = async () => {
      // three 一式を静的 import にすると、描画と同時にチャンクの取得・評価が始まってしまう。
      // アイドル待ちの後まで遅らせるため、ここで初めて読み込む
      const { createStage } = await import("./three/createStage")
      if (cancelled) return
      const stage = await createStage({
        canvas,
        mode,
        intro,
        modelBytes,
        inputs,
        curtain: curtainRef.current,
        onReady: () => {
          setShown(true)
          onReady(true)
        },
        onIntroDone,
      })
      if (cancelled) {
        stage.dispose()
        return
      }
      handle = stage
      stageRef.current = stage
    }

    // ファーストビューの描画と帯域・CPU を奪い合わないよう、3D の初期化は load 後のアイドルまで待つ
    const cancelIdle = runWhenIdleAfterLoad(() => {
      init().catch((error: unknown) => {
        // モデル未配置・WebGL非対応は正常系として扱う(静的な表示に切り替えるだけ)
        console.info("[stage] 3Dの舞台を初期化できなかったため、静的な表示に切り替えます。", error)
        if (!cancelled) onFail()
      })
    })

    return () => {
      cancelled = true
      cancelIdle()
      handle?.dispose()
      stageRef.current = null
      onReady(false)
    }
  }, [mode, intro, modelBytes, inputs, curtainRef, stageRef, onReady, onIntroDone, onFail])

  return (
    <canvas
      ref={canvasRef}
      data-stage
      aria-hidden="true"
      className={`pointer-events-none fixed inset-x-0 top-0 z-0 h-lvh w-full transition-opacity duration-700 ${
        shown ? "opacity-100" : "opacity-0"
      }`}
    />
  )
}
