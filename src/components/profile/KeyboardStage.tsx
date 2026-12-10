"use client"

import Image from "next/image"
import StageSlot from "@/components/stage/StageSlot"
import { useStage } from "@/components/stage/StageProvider"
import { keyboard } from "@/data/keyboard"

// 3Dの有無で同じ大きさの枠を使う(切り替わる時にレイアウトがずれないように)
const FRAME_CLASS = "h-[48dvh] w-full md:h-[70dvh]"

// 組み立ての演出が無い環境(reduced-motion・3D無し)では、同じモデルを Blender で描いた完成図を出す。
// reduced-motion では立ち位置の間を移動しないため、アバターがここへ来られない
export default function KeyboardStage() {
  const stage = useStage()
  if (stage?.mode === "live") return <StageSlot id="keyboard" className={FRAME_CLASS} />
  return (
    <div className={`relative ${FRAME_CLASS}`}>
      <Image
        src={keyboard.stillImage}
        alt={`${keyboard.name} の完成図。白い透過キーキャップに赤と黒の差し色、スイッチの下で青いLEDが光る左右分割キーボード`}
        fill
        sizes="(min-width: 768px) 55vw, 100vw"
        className="object-contain"
      />
    </div>
  )
}
