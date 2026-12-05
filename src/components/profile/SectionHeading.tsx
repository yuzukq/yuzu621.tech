interface SectionHeadingProps {
  /** 和文タイトルに添える英語名 */
  en: string
  title: string
}

// 英語ラベルは見出しの上に積まず、和文と同じ行に添える。全セクションの頭に大文字の
// ラベルが並ぶと、見出しの階層より装飾が目立つ
export default function SectionHeading({ en, title }: SectionHeadingProps) {
  return (
    <h2 className="flex flex-wrap items-baseline gap-x-4 gap-y-1 leading-tight">
      <span className="font-body text-3xl font-extrabold text-ink md:text-4xl">{title}</span>
      <span lang="en" className="font-display text-base font-medium text-ink-faint md:text-lg">
        {en}
      </span>
    </h2>
  )
}
