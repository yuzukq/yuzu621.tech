"use client"

import NextLink from "next/link"
import StageSlot from "@/components/stage/StageSlot"
import { useStage } from "@/components/stage/StageProvider"

// 演出ありの時だけ、最後にアバターが見送る場所を作る。静的な表示では不要な余白になるため描画しない
export default function Outro() {
  const stage = useStage()
  if (stage?.mode !== "live") return null

  return (
    <section id="outro" className="border-t border-border py-16 md:py-24">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 md:flex-row md:justify-between md:px-8">
        <div className="text-center md:text-left">
          <span className="block font-display text-xs font-medium uppercase tracking-[0.3em] text-accent">
            See you
          </span>
          <p className="mt-3 font-body text-2xl font-extrabold text-ink md:text-3xl">
            最後まで見てくれてありがとう！
          </p>
          <p className="mt-3 text-ink-muted">VRのこと、キーボードのこと、ブログにもいろいろ書いています。</p>
          <NextLink
            href="/"
            className="mt-6 inline-block rounded-lg border border-border bg-surface px-6 py-3 text-sm font-medium text-ink transition-colors duration-200 hover:border-border-strong hover:text-accent"
          >
            ブログへ
          </NextLink>
        </div>
        <StageSlot id="outro" className="h-[46dvh] w-full max-w-sm md:h-[58dvh] md:w-[40%] md:max-w-none" />
      </div>
    </section>
  )
}
