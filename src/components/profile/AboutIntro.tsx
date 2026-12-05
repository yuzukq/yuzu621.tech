"use client"

import Image from "next/image"
import NextLink from "next/link"
import StageSlot from "@/components/stage/StageSlot"
import { useStage } from "@/components/stage/StageProvider"
import { aboutMe } from "@/data/aboutme"
import FadeIn from "./FadeIn"
import SectionHeading from "./SectionHeading"
import SpeechBubble from "./SpeechBubble"

interface AboutIntroProps {
  description: string
}

const BLOG_LINK_CLASS =
  "mt-8 inline-block rounded-lg border border-border bg-surface px-6 py-3 text-sm font-medium text-ink transition-colors duration-200 hover:border-border-strong hover:text-accent"

export default function AboutIntro({ description }: AboutIntroProps) {
  const stage = useStage()
  const live = stage?.mode === "live"

  return (
    <>
      <SectionHeading eyebrow="About" title="自己紹介" />
      <div className="mt-10 flex flex-col items-center gap-8 md:mt-12 md:flex-row md:items-center md:gap-12">
        {live ? (
          // 舞台のアバターがここへ歩いてきて立つ
          <StageSlot id="about" className="h-[42dvh] w-full max-w-sm flex-shrink-0 md:h-[64dvh] md:w-[38%] md:max-w-none" />
        ) : (
          <div className="relative h-[220px] w-[220px] flex-shrink-0 overflow-hidden rounded-full border-4 border-border md:h-[260px] md:w-[260px]">
            <Image src={aboutMe.icon} alt="Profile Icon" fill className="object-cover" sizes="260px" />
          </div>
        )}
        <FadeIn className="flex-1">
          {live ? (
            <SpeechBubble>{description}</SpeechBubble>
          ) : (
            <p className="wrap-phrase whitespace-pre-line text-lg leading-loose text-ink-muted">{description}</p>
          )}
          <NextLink href="/" role="button" className={BLOG_LINK_CLASS}>
            ブログを読む
          </NextLink>
        </FadeIn>
      </div>
    </>
  )
}
