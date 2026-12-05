"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { useVrmShowcaseConditions } from "@/components/vrm/useVrmShowcaseConditions"
import Curtain from "./Curtain"
import type { CurtainBridge, IntroKind, StageHandle, StageInputs, StageMode, StationId } from "./types"

const StageCanvas = dynamic(() => import("./StageCanvas"), { ssr: false })

const INTRO_SEEN_KEY = "stage-intro-seen"
// スクロール復元やアンカー付きで開いた時は、すでに読みたい場所があるので奥へ歩く演出はしない
const FULL_INTRO_MAX_START_SCROLL_Y = 40

interface StageContextValue {
  /** null のときは3Dを使わない(データセーバー・低速回線・WebGL2非対応・読込失敗・SSR/初回CSR) */
  mode: StageMode | null
  isWide: boolean
  ready: boolean
  registerSlot: (id: StationId, el: HTMLElement | null) => void
  inputs: StageInputs
}

const StageContext = createContext<StageContextValue | null>(null)

export function useStage() {
  return useContext(StageContext)
}

/** スロット要素を立ち位置として登録する ref コールバック */
export function useStageSlot(id: StationId) {
  const stage = useStage()
  const register = stage?.registerSlot
  return useCallback((el: HTMLElement | null) => register?.(id, el), [register, id])
}

function supportsWebGL2(): boolean {
  const gl = document.createElement("canvas").getContext("webgl2")
  gl?.getExtension("WEBGL_lose_context")?.loseContext()
  return !!gl
}

function chooseIntro(): Exclude<IntroKind, "none"> {
  let seen = false
  try {
    seen = !!sessionStorage.getItem(INTRO_SEEN_KEY)
    sessionStorage.setItem(INTRO_SEEN_KEY, "1")
  } catch {
    // ストレージが使えない環境(プライベートモード等)では毎回初回として扱う
  }
  if (seen || window.location.hash || window.scrollY > FULL_INTRO_MAX_START_SCROLL_Y) return "lift"
  return "full"
}

interface StageProviderProps {
  children: React.ReactNode
  /** avatar.vrm の展開後サイズ。読込進捗の分母に使う */
  modelBytes: number
  productThumbnails: string[]
}

export default function StageProvider({ children, modelBytes, productThumbnails }: StageProviderProps) {
  const { motionOK, allow3d, isWide, evaluated } = useVrmShowcaseConditions()
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const mode: StageMode | null = !evaluated || !allow3d || failed ? null : motionOK ? "live" : "still"

  // live で初めて決め、その後は変えない(どう幕を上げるかはページを開いた瞬間だけで決まる)
  const [intro, setIntro] = useState<Exclude<IntroKind, "none"> | null>(null)
  const [heroHidden, setHeroHidden] = useState(false)
  const [curtainMounted, setCurtainMounted] = useState(true)
  const curtainRef = useRef<CurtainBridge | null>(null)
  const stageRef = useRef<StageHandle | null>(null)

  const slots = useRef(new Map<StationId, HTMLElement>()).current
  const inputs = useRef<StageInputs>({
    slots,
    productStep: { current: 0 },
    productDock: { current: null },
    techToken: { current: 0 },
    productThumbnails,
  }).current

  const registerSlot = useCallback(
    (id: StationId, el: HTMLElement | null) => {
      if (el) slots.set(id, el)
      else slots.delete(id)
    },
    [slots],
  )

  useEffect(() => {
    if (!supportsWebGL2()) setFailed(true)
  }, [])

  // アバターが出てこない環境では、幕を上げる役がいないのでその場で外す
  useEffect(() => {
    if (evaluated && mode === null) setCurtainMounted(false)
  }, [evaluated, mode])

  useEffect(() => {
    if (mode !== "live" || intro !== null) return
    const kind = chooseIntro()
    setIntro(kind)
    if (kind === "full") setHeroHidden(true)
  }, [mode, intro])

  // reduced-motion では演技をしないので、準備ができたら幕だけ上げる
  useEffect(() => {
    if (mode === "still" && ready) curtainRef.current?.liftAway()
  }, [mode, ready])

  // 目の前で幕を上げる演出の間は、Heroの文字を隠す(アバターの顔に重なるため)
  useEffect(() => {
    const root = document.documentElement
    if (heroHidden) root.dataset.stageIntro = "playing"
    else delete root.dataset.stageIntro
    return () => {
      delete root.dataset.stageIntro
    }
  }, [heroHidden])

  const endIntro = useCallback(() => setHeroHidden(false), [])

  // 読みたい人の邪魔をしない: ホイール・タッチ・キー・クリックのどれかで演出を打ち切る。
  // scroll イベントは見ない: アンカーやスクロール位置の復元による自動スクロールでも発火する
  const interruptible = curtainMounted || heroHidden
  useEffect(() => {
    if (!interruptible) return
    function skip() {
      if (stageRef.current) stageRef.current.skipIntro()
      else curtainRef.current?.liftAway()
      setHeroHidden(false)
    }
    const options = { passive: true } as const
    window.addEventListener("wheel", skip, options)
    window.addEventListener("touchmove", skip, options)
    window.addEventListener("keydown", skip)
    window.addEventListener("pointerdown", skip, options)
    return () => {
      window.removeEventListener("wheel", skip)
      window.removeEventListener("touchmove", skip)
      window.removeEventListener("keydown", skip)
      window.removeEventListener("pointerdown", skip)
    }
  }, [interruptible])

  const handleFail = useCallback(() => {
    curtainRef.current?.liftAway()
    setFailed(true)
    setHeroHidden(false)
  }, [])

  const value = useMemo(
    () => ({ mode, isWide, ready, registerSlot, inputs }),
    [mode, isWide, ready, registerSlot, inputs],
  )

  const canStart = mode === "still" || (mode === "live" && intro !== null)

  return (
    <StageContext.Provider value={value}>
      {children}
      {mode && canStart && (
        <StageCanvas
          mode={mode}
          intro={intro ?? "lift"}
          modelBytes={modelBytes}
          inputs={inputs}
          curtainRef={curtainRef}
          stageRef={stageRef}
          onReady={setReady}
          onIntroDone={endIntro}
          onFail={handleFail}
        />
      )}
      {curtainMounted && (
        <Curtain
          ref={curtainRef}
          onGone={() => {
            setCurtainMounted(false)
            // 3Dの引き継ぎ無しに上がった(スキップ・タイムアウト)なら、Heroの文字も戻す
            if (!stageRef.current) setHeroHidden(false)
          }}
        />
      )}
    </StageContext.Provider>
  )
}
