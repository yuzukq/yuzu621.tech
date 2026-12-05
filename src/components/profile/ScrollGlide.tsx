"use client"

import { useEffect } from "react"

// 区切りが近い時だけ送る範囲(画面高さに対する比率)。ピン区間の各ステップ用
const STEP_GLIDE_RANGE = 0.3
// scrollend が無いブラウザ(Safari)で、スクロールが止まったとみなすまでの時間
const IDLE_MS = 160
const EPSILON_PX = 2

interface Stop {
  /** その位置へ送る時の scrollY */
  y: number
  kind: "section" | "step"
  /** 画面に見えるセクションの区切り線(外側の section の上端)の文書上の位置 */
  line: number
  /** sticky header の下端(区切り線がこれより上なら、ヘッダーに隠れて見えない) */
  headerH: number
}

function readStops(): Stop[] {
  const maxY = document.documentElement.scrollHeight - window.innerHeight
  return [...document.querySelectorAll<HTMLElement>("[data-scroll-stop]")]
    .filter((el) => {
      // 内側に区切りを持つセクション(ショーケース)は、内側の位置(ピンの始まり)を使う
      if (el.dataset.scrollStop !== "section") return true
      return !el.querySelector('[data-scroll-stop="section"]')
    })
    .map((el) => {
      const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0
      const y = el.getBoundingClientRect().top + window.scrollY - margin
      const section = el.closest("section") ?? el
      const line = section.getBoundingClientRect().top + window.scrollY
      const headerH = parseFloat(getComputedStyle(section).scrollMarginTop) || 0
      const kind: Stop["kind"] = el.dataset.scrollStop === "step" ? "step" : "section"
      return { y: Math.min(Math.max(y, 0), maxY), kind, line, headerH }
    })
    .sort((a, b) => a.y - b.y)
}

/**
 * スクロールが止まった位置から送り先を決める。null なら送らない。
 * セクションの境目が画面の途中に見えている時は、進む向きの区切りへ必ず合わせる
 * (下へ: 次のセクションの先頭 / 上へ: 前のセクションの終わり、短ければ先頭)。
 * 境目が見えていない(長いセクションの途中・ピン区間の中)時は、先のステップが近い時だけ送る
 */
function chooseTarget(stops: Stop[], y: number, direction: number, viewportH: number): number | null {
  if (stops.some((s) => Math.abs(s.y - y) <= EPSILON_PX)) return null
  const sections = stops.filter((s) => s.kind === "section")

  const crossing = sections.find(
    (s) => s.line - y > s.headerH + EPSILON_PX && s.line - y < viewportH - EPSILON_PX && s.y > y,
  )
  if (crossing) {
    if (direction > 0) return crossing.y
    const before = stops.filter((s) => s.y < crossing.y)
    const previous = before[before.length - 1]
    if (!previous) return 0
    // ピン区間の直後なら、最後のステップ(最後のカードが見えている位置)へ戻す
    if (previous.kind === "step") return previous.y < y ? previous.y : null
    // 前のセクションの終わりを画面の下端に合わせる(画面より短ければ先頭)
    return Math.min(Math.max(previous.y, crossing.line - viewportH), y)
  }

  const ahead = direction > 0 ? stops.find((s) => s.y > y + EPSILON_PX) : [...stops].reverse().find((s) => s.y < y - EPSILON_PX)
  if (ahead && Math.abs(ahead.y - y) <= viewportH * STEP_GLIDE_RANGE) return ahead.y
  return null
}

// セクションの境目が画面の途中にある中途半端な位置で止まらないよう、スクロールが止まったら
// 区切りのよい位置まで滑らかに送る。
// CSS Scroll Snap は使わない: 止まり位置の間隔が画面1枚分あると、Chrome はマウスホイールの
// 1刻みごとに直前の止まり位置へ引き戻し、細かいスクロールで先へ進めなくなる。ここでは
// 常にスクロールしていた向きへ送るので、小刻みに回しても引き戻されない
export default function ScrollGlide() {
  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const hasScrollEnd = "onscrollend" in window
    let lastY = window.scrollY
    let direction = 0
    let gliding = false
    let pointerDown = false
    let idleTimer = 0

    function settle() {
      if (gliding) {
        gliding = false
        return
      }
      if (reducedMotion.matches || pointerDown || direction === 0) return
      const target = chooseTarget(readStops(), window.scrollY, direction, window.innerHeight)
      if (target === null) return
      gliding = true
      window.scrollTo({ top: target, behavior: "smooth" })
    }

    function onScroll() {
      const y = window.scrollY
      if (!gliding && y !== lastY) direction = Math.sign(y - lastY)
      lastY = y
      window.clearTimeout(idleTimer)
      if (!hasScrollEnd) idleTimer = window.setTimeout(settle, IDLE_MS)
    }
    // 送っている途中にユーザーが操作したら、その操作を優先する
    function onUserInput() {
      gliding = false
    }
    function onPointerDown() {
      pointerDown = true
      gliding = false
    }
    function onPointerUp() {
      pointerDown = false
    }

    const passive = { passive: true } as const
    window.addEventListener("scroll", onScroll, passive)
    window.addEventListener("scrollend", settle)
    window.addEventListener("wheel", onUserInput, passive)
    window.addEventListener("touchstart", onUserInput, passive)
    window.addEventListener("keydown", onUserInput)
    window.addEventListener("pointerdown", onPointerDown, passive)
    window.addEventListener("pointerup", onPointerUp, passive)
    return () => {
      window.clearTimeout(idleTimer)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("scrollend", settle)
      window.removeEventListener("wheel", onUserInput)
      window.removeEventListener("touchstart", onUserInput)
      window.removeEventListener("keydown", onUserInput)
      window.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("pointerup", onPointerUp)
    }
  }, [])

  return null
}
