"use client"

import { useEffect, useImperativeHandle, useRef, type Ref } from "react"
import type { CurtainBridge } from "./types"

const LETTERING = "じゅんびちゅう"
// 1文字ずつ少し傾けて上下にずらし、マーカーで手書きした揺らぎを出す(度, em)
const LETTER_TILT: ReadonlyArray<readonly [number, number]> = [
  [-5, 0.02],
  [4, 0.08],
  [-2, -0.03],
  [5, 0.04],
  [-4, -0.02],
  [3, 0.07],
  [-3, 0],
]
// 回線が遅くても、ページを人質に取り続けない。JSが動かなかった場合は globals.css の
// アニメーションが同じ時間で幕を上げる
const GIVE_UP_MS = 25_000
const LIFT_MS = 900

type CurtainState = "down" | "handoff" | "lifting"

interface CurtainProps {
  ref: Ref<CurtainBridge | null>
  onGone: () => void
}

// SSRの時点から閉じた状態で出す。アバターの準備ができるまで、待機中の仮表示を見せないため
export default function Curtain({ ref, onGone }: CurtainProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const pencilRef = useRef<SVGPathElement>(null)
  const percentRef = useRef<HTMLSpanElement>(null)
  const stateRef = useRef<CurtainState>("down")
  const onGoneRef = useRef(onGone)
  onGoneRef.current = onGone

  useImperativeHandle(
    ref,
    (): CurtainBridge => {
      const lift = () => {
        const el = rootRef.current
        if (!el || stateRef.current === "lifting") return
        stateRef.current = "lifting"
        el.dataset.state = "lifting"
        el.style.transition = `transform ${LIFT_MS}ms cubic-bezier(0.6, 0, 0.3, 1)`
        el.style.transform = "translateY(-110%)"
        window.setTimeout(() => onGoneRef.current(), LIFT_MS + 50)
      }
      return {
        setProgress(ratio) {
          const clamped = Math.min(Math.max(ratio, 0), 1)
          pencilRef.current?.style.setProperty("stroke-dashoffset", String(1 - clamped))
          if (percentRef.current) percentRef.current.textContent = `${Math.round(clamped * 100)}%`
        },
        setHem(px) {
          const el = rootRef.current
          if (!el || stateRef.current === "lifting") return
          stateRef.current = "handoff"
          el.style.transition = "none"
          el.style.transform = px === null ? "translateY(0)" : `translateY(${px - el.offsetHeight}px)`
        },
        liftAway: lift,
        isWaiting() {
          return stateRef.current === "down"
        },
      }
    },
    [],
  )

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    // CSSのアニメーションが既に幕を上げた後なら、止めると幕が下り直してしまう
    if (performance.now() > GIVE_UP_MS) {
      onGoneRef.current()
      return
    }
    // 以降はJSが上げる。CSSのアニメーションはインラインの transform より優先されるため止める
    el.dataset.held = "true"
    const giveUpTimer = window.setTimeout(() => {
      if (stateRef.current !== "down") return
      stateRef.current = "lifting"
      el.dataset.state = "lifting"
      el.style.transition = `transform ${LIFT_MS}ms cubic-bezier(0.6, 0, 0.3, 1)`
      el.style.transform = "translateY(-110%)"
      window.setTimeout(() => onGoneRef.current(), LIFT_MS + 50)
    }, GIVE_UP_MS)
    return () => window.clearTimeout(giveUpTimer)
  }, [])

  return (
    <div
      ref={rootRef}
      role="status"
      aria-live="polite"
      // クリックは下のページへ素通しする(押した時点でProvider側が幕を上げる)
      className="curtain curtain-paper pointer-events-none fixed inset-x-0 top-0 z-30 h-lvh"
    >
      <PaperFrame />

      <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-6">
        <p aria-hidden="true" className="curtain-lettering flex whitespace-nowrap">
          {[...LETTERING].map((char, i) => {
            const [deg, dy] = LETTER_TILT[i % LETTER_TILT.length]
            return (
              <span key={i} className="inline-block" style={{ transform: `translateY(${dy}em) rotate(${deg}deg)` }}>
                {char}
              </span>
            )
          })}
        </p>
        <svg aria-hidden="true" viewBox="0 0 300 16" className="h-4 w-[min(70vw,26rem)] overflow-visible">
          {/* 下書きの薄い線の上を、読込の進捗に合わせて鉛筆でなぞる */}
          <path className="curtain-ink opacity-15" d={PENCIL_PATH} strokeWidth={1.5} />
          <path
            ref={pencilRef}
            className="curtain-ink curtain-pencil-line"
            d={PENCIL_PATH}
            // 破線の長さを pathLength 基準で数えるため、vector-effect は付けない
            pathLength={1}
            strokeWidth={2}
          />
        </svg>
        <p className="curtain-note text-sm tabular-nums">
          <span className="sr-only">読み込み中 </span>
          {/* 取得が始まるのは load とアイドル待ちの後。それまで 0% を出すと止まって見える */}
          <span ref={percentRef} />
        </p>
        <p aria-hidden="true" className="curtain-note text-xs opacity-70">
          スクロールするとすぐに読めます
        </p>
      </div>

      <div aria-hidden="true" className="curtain-edge absolute inset-x-0 bottom-0" />
    </div>
  )
}

const PENCIL_PATH = "M3 9 C 48 5, 92 12, 146 8 S 238 5, 297 10"

// 画用紙の縁の手描きの枠と、四隅の落書き。四隅に留めるので画面の縦横比が変わっても崩れない
function PaperFrame() {
  return (
    <div aria-hidden="true" className="curtain-frame absolute">
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1000 1000" preserveAspectRatio="none">
        <g className="curtain-ink" strokeWidth={1.2}>
          <path vectorEffect="non-scaling-stroke" d="M90 8 C 300 5, 600 11, 905 6" />
          <path vectorEffect="non-scaling-stroke" d="M992 120 C 995 400, 989 650, 994 905" />
          <path vectorEffect="non-scaling-stroke" d="M960 994 C 700 990, 420 996, 110 991" />
          <path vectorEffect="non-scaling-stroke" d="M8 880 C 5 620, 11 360, 6 95" />
        </g>
      </svg>
      <svg className="absolute left-0 top-0 h-[clamp(22px,4vmin,34px)] w-[clamp(22px,4vmin,34px)] -translate-x-1/3 -translate-y-1/3" viewBox="0 0 24 24">
        <path className="curtain-ink" strokeWidth={1.1} d="M12 2.5 L14.4 8.6 L21 9.2 L16 13.4 L17.6 20 L12 16.5 L6.4 20 L8 13.4 L3 9.2 L9.6 8.6 Z" />
      </svg>
      <svg className="absolute right-0 top-0 h-[clamp(40px,8vmin,72px)] w-[clamp(40px,8vmin,72px)] translate-x-1/4 -translate-y-1/4" viewBox="0 0 40 40">
        <g className="curtain-ink" strokeWidth={1.1}>
          <path d="M8 4 C 16 14, 24 24, 33 37" />
          <path d="M13 11 C 8 9, 5 10, 4 15 C 9 16, 12 14, 13 11 Z" />
          <path d="M14 11 C 16 5, 20 4, 24 5 C 23 10, 18 12, 14 11 Z" />
          <path d="M20 20 C 14 18, 11 20, 10 25 C 15 26, 18 24, 20 20 Z" />
          <path d="M21 20 C 24 14, 28 13, 32 14 C 31 19, 26 21, 21 20 Z" />
          <path d="M27 29 C 22 28, 19 30, 18 34 C 23 35, 26 33, 27 29 Z" />
        </g>
      </svg>
      <svg className="absolute bottom-0 left-0 h-[clamp(24px,4.5vmin,40px)] w-[clamp(24px,4.5vmin,40px)] -translate-x-1/4 translate-y-1/4" viewBox="0 0 24 24">
        <path className="curtain-ink" strokeWidth={1.1} d="M12 12 C 12 10.5, 14 10.5, 14 12 C 14 14, 11 14.5, 10 12.5 C 9 10, 11.5 8, 14 8.5 C 17 9, 18 12.5, 16.5 15 C 14.5 18, 9.5 18, 7.5 15 C 5.5 12, 6.5 7, 10.5 5.5 C 14 4.2, 18.5 5.5, 20.5 9" />
      </svg>
      <svg className="absolute bottom-0 right-0 h-[clamp(26px,5vmin,44px)] w-[clamp(64px,13vmin,112px)] -translate-x-[8%] -translate-y-1/3" viewBox="0 0 100 40">
        <g className="curtain-ink" strokeWidth={1}>
          <path d="M4 36 L 92 6" />
          <path d="M40 30 L 88 13 L 50 27 L 90 15 L 58 26 L 86 18" />
        </g>
      </svg>
    </div>
  )
}
