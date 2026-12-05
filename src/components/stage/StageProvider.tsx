"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { useVrmShowcaseConditions } from "@/components/vrm/useVrmShowcaseConditions"
import Curtain from "./Curtain"
import type { CurtainBridge, StageHandle, StageInputs, StageMode, StationId } from "./types"

const StageCanvas = dynamic(() => import("./StageCanvas"), { ssr: false })

const INTRO_SEEN_KEY = "stage-intro-seen"
// スクロール復元やアンカー付きで開いた時は、すでに読みたい場所があるので幕を降ろさない
const INTRO_MAX_START_SCROLL_Y = 40
const INTERACTION_SCROLL_PX = 8

interface StageContextValue {
  /** null のときは3Dを使わない(データセーバー・低速回線・読込失敗・SSR/初回CSR) */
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

function canPlayIntro(): boolean {
  try {
    if (sessionStorage.getItem(INTRO_SEEN_KEY)) return false
  } catch {
    // ストレージが使えない環境(プライベートモード等)では毎回演じる
  }
  if (window.location.hash || window.scrollY > INTRO_MAX_START_SCROLL_Y) return false
  return !!document.createElement("canvas").getContext("webgl2")
}

interface StageProviderProps {
  children: React.ReactNode
  /** avatar.vrm の展開後サイズ。読込進捗の分母に使う */
  modelBytes: number
  productThumbnails: string[]
}

export default function StageProvider({ children, modelBytes, productThumbnails }: StageProviderProps) {
  const { motionOK, allow3d, isWide } = useVrmShowcaseConditions()
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const mode: StageMode | null = !allow3d || failed ? null : motionOK ? "live" : "still"

  // null: 未判定。live で初めて判定し、その後は変えない(幕を降ろすかはページを開いた瞬間だけで決まる)
  const [playIntro, setPlayIntro] = useState<boolean | null>(null)
  const [introActive, setIntroActive] = useState(false)
  const [curtainMounted, setCurtainMounted] = useState(false)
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
    if (mode !== "live" || playIntro !== null) return
    const play = canPlayIntro()
    setPlayIntro(play)
    if (!play) return
    try {
      sessionStorage.setItem(INTRO_SEEN_KEY, "1")
    } catch {
      // 保存できなくても演出は続ける
    }
    setIntroActive(true)
    setCurtainMounted(true)
  }, [mode, playIntro])

  // 幕が降りている間とイントロ中は、Heroの文字を隠す(アバターの顔に重なるため)
  useEffect(() => {
    const root = document.documentElement
    if (introActive) root.dataset.stageIntro = "playing"
    else delete root.dataset.stageIntro
    return () => {
      delete root.dataset.stageIntro
    }
  }, [introActive])

  const endIntro = useCallback(() => setIntroActive(false), [])

  // 読みたい人の邪魔をしない: スクロール・ホイール・キー・クリックのどれかで演出を打ち切る
  useEffect(() => {
    if (!introActive) return
    const startY = window.scrollY
    function skip() {
      if (stageRef.current) stageRef.current.skipIntro()
      else curtainRef.current?.liftAway()
      setIntroActive(false)
    }
    function onScroll() {
      if (Math.abs(window.scrollY - startY) > INTERACTION_SCROLL_PX) skip()
    }
    const options = { passive: true } as const
    window.addEventListener("scroll", onScroll, options)
    window.addEventListener("wheel", skip, options)
    window.addEventListener("touchmove", skip, options)
    window.addEventListener("keydown", skip)
    window.addEventListener("pointerdown", skip, options)
    return () => {
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("wheel", skip)
      window.removeEventListener("touchmove", skip)
      window.removeEventListener("keydown", skip)
      window.removeEventListener("pointerdown", skip)
    }
  }, [introActive])

  const handleFail = useCallback(() => {
    curtainRef.current?.liftAway()
    setFailed(true)
    setIntroActive(false)
  }, [])

  const value = useMemo(
    () => ({ mode, isWide, ready, registerSlot, inputs }),
    [mode, isWide, ready, registerSlot, inputs],
  )

  // still は判定待ちが無い。live はイントロを演じるかが決まってから初期化する
  const canStart = mode === "still" || (mode === "live" && playIntro !== null)

  return (
    <StageContext.Provider value={value}>
      {children}
      {mode && canStart && (
        <StageCanvas
          mode={mode}
          playIntro={playIntro ?? false}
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
            // 3Dの引き継ぎ無しに上がった(スキップ・タイムアウト)ならイントロも終わり
            if (!stageRef.current) setIntroActive(false)
          }}
        />
      )}
    </StageContext.Provider>
  )
}
