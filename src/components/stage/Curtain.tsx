"use client"

import { useEffect, useImperativeHandle, useRef, type Ref } from "react"
import type { CurtainBridge } from "./types"

const LOADING_KEYS = ["N", "O", "W", " ", "L", "O", "A", "D", "I", "N", "G"]
const DESCEND_MS = 1100
// 読込が一瞬で終わった場合も、幕が降りたことを認識できるだけは見せる
const MIN_HOLD_MS = 450
// 回線が遅くても、ページを人質に取り続けない
const GIVE_UP_MS = 25_000
const LIFT_MS = 900

type CurtainState = "descending" | "down" | "handoff" | "lifting"

interface CurtainProps {
  ref: Ref<CurtainBridge | null>
  onGone: () => void
}

export default function Curtain({ ref, onGone }: CurtainProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const keyRefs = useRef<Array<HTMLSpanElement | null>>([])
  const percentRef = useRef<HTMLSpanElement>(null)
  const stateRef = useRef<CurtainState>("descending")
  const downPromise = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null)
  const onGoneRef = useRef(onGone)
  onGoneRef.current = onGone

  if (!downPromise.current) {
    let resolve = () => {}
    const promise = new Promise<void>((r) => {
      resolve = r
    })
    downPromise.current = { promise, resolve }
  }

  useImperativeHandle(
    ref,
    (): CurtainBridge => ({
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
      liftAway() {
        const el = rootRef.current
        if (!el || stateRef.current === "lifting") return
        stateRef.current = "lifting"
        el.style.transition = `transform ${LIFT_MS}ms cubic-bezier(0.6, 0, 0.3, 1)`
        el.style.transform = "translateY(-110%)"
        window.setTimeout(() => onGoneRef.current(), LIFT_MS + 50)
      },
      isWaiting() {
        return stateRef.current === "descending" || stateRef.current === "down"
      },
      whenDown() {
        return downPromise.current!.promise
      },
    }),
    [],
  )

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    // 初回描画(上に隠れた位置)を確定させてから降ろす
    const frame = requestAnimationFrame(() => {
      el.style.transition = `transform ${DESCEND_MS}ms cubic-bezier(0.22, 1.1, 0.36, 1)`
      el.style.transform = "translateY(0)"
    })
    const downTimer = window.setTimeout(() => {
      if (stateRef.current === "descending") stateRef.current = "down"
      downPromise.current?.resolve()
    }, DESCEND_MS + MIN_HOLD_MS)
    const giveUpTimer = window.setTimeout(() => {
      if (stateRef.current === "descending" || stateRef.current === "down") {
        el.style.transition = `transform ${LIFT_MS}ms cubic-bezier(0.6, 0, 0.3, 1)`
        el.style.transform = "translateY(-110%)"
        stateRef.current = "lifting"
        window.setTimeout(() => onGoneRef.current(), LIFT_MS + 50)
      }
    }, GIVE_UP_MS)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(downTimer)
      window.clearTimeout(giveUpTimer)
      // 降りきる前に外された場合も、待っている3D側を止めたままにしない
      downPromise.current?.resolve()
    }
  }, [])

  return (
    <div
      ref={rootRef}
      role="status"
      aria-live="polite"
      // クリックは下のページへ素通しする(押した時点でProvider側が幕を上げる)
      className="curtain pointer-events-none fixed inset-x-0 top-0 z-30 h-lvh"
      style={{ transform: "translateY(-110%)" }}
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
          <span ref={percentRef}>0%</span>
        </p>
        <p aria-hidden="true" className="text-xs text-white/45">
          スクロールするとすぐに読めます
        </p>
      </div>
    </div>
  )
}
