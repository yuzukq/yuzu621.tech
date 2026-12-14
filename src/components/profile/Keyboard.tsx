import { keyboard } from "@/data/keyboard"
import SectionHeading from "./SectionHeading"
import KeyboardStage from "./KeyboardStage"

export default function Keyboard() {
  return (
    // 止まり位置の余白はヘッダーの高さ(4.5rem)に揃える。scroll-mt-20 だとヘッダーとの間に
    // 前のセクションの末尾が細く覗き、境目が画面の途中に見える
    <section
      id="keyboard"
      data-scroll-stop="section"
      className="group/keyboard relative flex min-h-dvh scroll-mt-[4.5rem] items-center border-t border-border"
    >
      <div className="mx-auto grid w-full max-w-6xl items-center gap-8 px-4 py-20 md:grid-cols-[1fr_1.15fr] md:gap-12 md:px-8">
        {/* アバターは左に大きく置き、文字は右で読ませる(Hero と左右を入れ替える) */}
        <KeyboardStage />
        {/* 組み立て中はキーボードを画面の中央に大きく映すので、組み上がって両手に収まるまで文字を隠す */}
        <div data-stage-await className="min-w-0 transition-opacity duration-500 group-has-[[data-keyboard=assembled]]/keyboard:opacity-0 group-has-[[data-keyboard=assembling]]/keyboard:opacity-0 group-has-[[data-keyboard=handoff]]/keyboard:opacity-0">
          <SectionHeading en="Keyboard" title="自作キーボード" />
          <p className="wrap-phrase mt-6 leading-loose text-ink">{keyboard.description}</p>
          <dl className="mt-8 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 text-sm">
            {keyboard.specs.map((spec) => (
              <div key={spec.label} className="contents">
                <dt className="border-b border-border py-2 text-ink-faint">{spec.label}</dt>
                <dd className="border-b border-border py-2 text-ink">{spec.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}
