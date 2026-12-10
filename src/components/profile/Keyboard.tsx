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
      className="relative flex min-h-dvh scroll-mt-[4.5rem] items-center border-t border-border"
    >
      <div className="mx-auto grid w-full max-w-6xl items-center gap-8 px-4 py-20 md:grid-cols-[1fr_1.15fr] md:gap-12 md:px-8">
        {/* 組み立ては画面の主役なので左に大きく置き、文字は右で読ませる(Hero と左右を入れ替える)。
            モバイルでも文字より上に置く: 手元を見下ろす構図では、画面で作業台より上にアバターの体が
            映るため、作業台が文字の下だと体が文字に重なる */}
        <KeyboardStage />
        <div className="min-w-0">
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
