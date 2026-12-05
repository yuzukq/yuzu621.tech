"use client"

import VrmFallback from "@/components/vrm/VrmFallback"
import { useStage, useStageSlot } from "./StageProvider"
import type { StationId } from "./types"

interface StageSlotProps {
  id: StationId
  className?: string
  /** 3Dが表示されるまでの間、プレースホルダを重ねる */
  placeholder?: boolean
}

// アバターが立つ位置と大きさだけを決める空の箱。実際の描画はページ背後の舞台が行う
export default function StageSlot({ id, className, placeholder = false }: StageSlotProps) {
  const stage = useStage()
  const ref = useStageSlot(id)

  return (
    <div ref={ref} aria-hidden="true" data-stage-slot={id} className={`relative ${className ?? ""}`}>
      {placeholder && (
        <div
          data-stage-placeholder
          className={`absolute inset-0 flex items-center justify-center transition-opacity duration-700 ${
            stage?.ready ? "opacity-0" : "opacity-100"
          }`}
        >
          <VrmFallback />
        </div>
      )}
    </div>
  )
}
