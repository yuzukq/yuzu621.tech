"use client"

import { useEffect, useImperativeHandle, useRef, type Ref } from "react"
import type { CurtainBridge } from "./types"

const LOADING_KEYS = ["N", "O", "W", " ", "L", "O", "A", "D", "I", "N", "G"]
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
  const keyRefs = useRef<Array<HTMLSpanElement | null>>([])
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
        el.style.transition = `transform ${LIFT_MS}ms cubic-bezier(0.6, 0, 0.3, 1)`
        el.style.transform = "translateY(-110%)"
        window.setTimeout(() => onGoneRef.current(), LIFT_MS + 50)
      }
      return {
        setProgress(ratio) {
          const lit = Math.round(Math.min(Math.max(ratio, 0), 1) * LOADING_KEYS.length)
          keyRefs.current.forEach((key, i) => {
            if (key) key.dataset.lit = i < lit ? "true" : "false"
          })
          if (percentRef.current) percentRef.current.textContent = `${Math.round(ratio * 100)}%`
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
      className="curtain pointer-events-none fixed inset-x-0 top-0 z-30 h-lvh"
    >
      <div aria-hidden="true" className="curtain-fabric absolute inset-0" />
      <div aria-hidden="true" className="curtain-valance absolute inset-x-0 top-0" />
      <div aria-hidden="true" className="curtain-hem absolute inset-x-0 bottom-0" />

      <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 px-6">
        <span aria-hidden="true" className="font-mono text-xs uppercase tracking-[0.4em] text-white/60">
          yuzu621.tech
        </span>
        <div aria-hidden="true" className="flex flex-wrap items-end justify-center gap-1.5 sm:gap-2">
          {LOADING_KEYS.map((char, i) => (
            <span
              key={i}
              ref={(el) => {
                keyRefs.current[i] = el
              }}
              data-lit="false"
              className={`curtain-key ${char === " " ? "curtain-key-space" : ""}`}
            >
              {char === " " ? "" : char}
            </span>
          ))}
        </div>
        <p className="font-mono text-sm text-white/70">
          <span className="sr-only">読み込み中 </span>
          {/* 取得が始まるのは load とアイドル待ちの後。それまで 0% を出すと止まって見える */}
          <span ref={percentRef} />
        </p>
        <p aria-hidden="true" className="text-xs text-white/45">
          スクロールするとすぐに読めます
        </p>
      </div>
    </div>
  )
}
