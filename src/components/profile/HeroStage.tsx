"use client"

import Image from "next/image"
import StageSlot from "@/components/stage/StageSlot"
import { useStage } from "@/components/stage/StageProvider"
import { aboutMe } from "@/data/aboutme"

// 3Dの有無で同じ大きさの枠を使う(幕の下で切り替わる時にレイアウトがずれないように)
const FRAME_CLASS = "mx-auto h-[44dvh] w-full max-w-sm md:h-[68dvh] md:max-w-none"

// 3Dを使わない環境(SSR・no-JS・データセーバー・読込失敗)ではプロフィール画像を出す
export default function HeroStage() {
  const stage = useStage()
  if (stage?.mode) return <StageSlot id="hero" className={FRAME_CLASS} />
  return (
    <div className={`flex items-center justify-center ${FRAME_CLASS}`}>
      <div className="relative aspect-square w-[min(72%,20rem)] overflow-hidden rounded-full border border-border">
        <Image src={aboutMe.icon} alt="Profile Icon" fill priority className="object-cover" sizes="20rem" />
      </div>
    </div>
  )
}
