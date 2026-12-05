"use client"

import { useStageSlot } from "./StageProvider"
import type { StationId } from "./types"

interface StageSlotProps {
  id: StationId
  className?: string
}

// アバターが立つ位置と大きさだけを決める空の箱。実際の描画はページ背後の舞台が行う
export default function StageSlot({ id, className }: StageSlotProps) {
  const ref = useStageSlot(id)
  return <div ref={ref} aria-hidden="true" data-stage-slot={id} className={`relative ${className ?? ""}`} />
}
