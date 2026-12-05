"use client"

import StageSlot from "@/components/stage/StageSlot"
import { useStage } from "@/components/stage/StageProvider"
import VrmFallback from "@/components/vrm/VrmFallback"

// 3Dを使わない環境(SSR・no-JS・データセーバー・読込失敗)ではCSSだけのプレースホルダ
export default function HeroStage() {
  const stage = useStage()
  if (!stage?.mode) return <VrmFallback />
  return <StageSlot id="hero" placeholder className="mx-auto h-[44dvh] w-full max-w-sm md:h-[68dvh] md:max-w-none" />
}
