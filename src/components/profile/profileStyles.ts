// 枠付きのゴーストボタンは使わない。行き先が分かる文字リンクとして見せ、ホバーの合図は
// 下線の濃さの変化ひとつに絞る(矢印は inline-block にして下線から外す)
export const ARROW_LINK_CLASS =
  "inline-flex min-h-11 items-center gap-2 font-medium text-accent underline decoration-accent/35 decoration-1 underline-offset-[6px] transition-[text-decoration-color] duration-200 hover:decoration-accent focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"

export const ARROW_CLASS = "inline-block"

// 技術名の並び。枠付きのチップを並べると、カードの中に小箱が敷き詰められて情報より枠が目立つ
export const TECH_LIST_CLASS = "flex flex-wrap gap-x-2 font-mono text-xs text-ink-faint"
export const TECH_ITEM_CLASS = "after:ml-2 after:content-['/'] last:after:content-none"

// Tech Stack のカテゴリ。名前は大文字・字間広めのラベルにせず、普通の小見出しとして読ませる
export const SKILL_CATEGORY_TITLE_CLASS = "font-display text-xl font-semibold text-ink"
// 仕様表のように罫線で区切った2列。並びが揃うので、項目数の違うカテゴリ同士でも読み比べやすい
export const SKILL_LIST_CLASS = "mt-4 grid grid-cols-2 gap-x-6"
export const SKILL_ITEM_CLASS = "border-b border-border py-2 text-ink"
