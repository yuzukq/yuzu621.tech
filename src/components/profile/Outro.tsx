"use client"

import NextLink from "next/link"
import StageSlot from "@/components/stage/StageSlot"
import { useStage } from "@/components/stage/StageProvider"
import { ARROW_CLASS, ARROW_LINK_CLASS } from "./profileStyles"

// 演出ありの時だけ、最後にアバターが見送る場所を作る。静的な表示では不要な余白になるため描画しない
export default function Outro() {
  const stage = useStage()
  if (stage?.mode !== "live") return null

  return (
    <section id="outro" data-scroll-stop="section" className="scroll-mt-[4.5rem] border-t border-border py-16 md:py-24">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 md:flex-row md:justify-between md:px-8">
        <div data-stage-await className="text-center md:text-left">
          <p className="font-body text-2xl font-extrabold text-ink md:text-3xl">
            最後まで見てくれてありがとう！
          </p>
          <p className="mt-3 text-ink-muted">VRのこと、キーボードのこと、ブログにもいろいろ書いています。</p>
          <NextLink href="/" className={`mt-4 ${ARROW_LINK_CLASS}`}>
            ブログへ
            <span aria-hidden="true" className={ARROW_CLASS}>
              →
            </span>
          </NextLink>
        </div>
        <StageSlot id="outro" className="h-[46dvh] w-full max-w-sm md:h-[58dvh] md:w-[40%] md:max-w-none" />
      </div>
    </section>
  )
}
