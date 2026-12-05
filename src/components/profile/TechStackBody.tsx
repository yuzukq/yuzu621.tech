"use client"

import type { SkillCategory } from "@/data/skills"
import { useStage } from "@/components/stage/StageProvider"
import FadeIn from "./FadeIn"
import { SKILL_CATEGORY_TITLE_CLASS, SKILL_ITEM_CLASS, SKILL_LIST_CLASS } from "./profileStyles"
import SectionHeading from "./SectionHeading"
import TechStackShowcase from "./TechStackShowcase"

interface TechStackBodyProps {
  categories: SkillCategory[]
}

// スクロール連動のアバター演出はlg以上・prefers-reduced-motionでない・低速回線でない
// 場合のみ使う。SSR/初回CSRは常にフォールバックの静的グリッドを描画する: これにより
// hydrationミスマッチを避けつつ、no-js環境やクローラーにも全カテゴリの内容がそのまま届く
export default function TechStackBody({ categories }: TechStackBodyProps) {
  const stage = useStage()
  const showcase = stage?.mode === "live" && stage.isWide

  if (showcase) {
    return (
      <div className="mt-12">
        <TechStackShowcase categories={categories} />
      </div>
    )
  }

  return (
    <>
      <SectionHeading en="Tech Stack" title="技術スタック" />
      <p className="wrap-phrase mt-6 text-ink-muted">
        これまでに勉強したり開発で触れてきた技術スタック・ツールを、カテゴリ別にまとめています。
      </p>

      <div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-2">
        {categories.map((category, index) => (
          <FadeIn key={category.id} delay={index * 100} className="h-full">
            <div className="flex h-full flex-col rounded-2xl border border-border bg-surface p-6">
              <h3 className={SKILL_CATEGORY_TITLE_CLASS}>{category.label}</h3>

              <ul className={SKILL_LIST_CLASS}>
                {category.items.map((item) => (
                  <li key={item} className={SKILL_ITEM_CLASS}>
                    {item}
                  </li>
                ))}
              </ul>

              {category.note && (
                <p className="wrap-phrase mt-5 border-t border-border pt-4 text-sm leading-relaxed text-ink-muted">
                  {category.note}
                </p>
              )}
            </div>
          </FadeIn>
        ))}
      </div>
    </>
  )
}
