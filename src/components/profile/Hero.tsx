import NextLink from "next/link"
import { FaDiscord, FaGithub } from "react-icons/fa"
import { aboutMe } from "@/data/aboutme"
import HeroStage from "./HeroStage"
import FadeIn from "./FadeIn"
import { ARROW_CLASS, ARROW_LINK_CLASS } from "./profileStyles"

// Footer.tsx と同じ実在の連絡先URLを使う(プロフィールのリンク切れ防止のため勝手に増やさない)
const SOCIAL_LINKS = [
  { href: "https://github.com/yuzukq", label: "GitHub", Icon: FaGithub },
  { href: "https://discord.gg/8HPdqbZF", label: "Discord", Icon: FaDiscord },
]

export default function Hero() {
  return (
    <section
      id="hero"
      data-scroll-stop="section"
      className="relative flex min-h-[calc(100dvh-4.5rem)] scroll-mt-20 items-center overflow-hidden"
    >
      <div className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 py-10 md:grid-cols-[1.15fr_1fr] md:gap-10 md:px-8 md:py-14">
        {/* テキストはフェードさせない: LCP要素になり、フェードがあると Lighthouse の
            シミュレーションで LCP が three.js/VRM の初期化完了まで遅れる。
            イントロ中だけJSが付ける属性で隠す(globals.css) */}
        <div data-hero-copy data-stage-await className="min-w-0">
          <h1 className="text-balance font-display text-[clamp(3rem,8vw,5.5rem)] font-bold leading-[0.95] tracking-[-0.03em] text-ink">
            Yuzu
          </h1>
          <p className="mt-4 text-lg text-ink-muted md:text-xl">Computer Science Student / VR Enthusiast</p>

          <p className="wrap-phrase mt-7 max-w-xl whitespace-pre-line leading-loose text-ink">
            {aboutMe.description.trim()}
          </p>

          <div className="mt-6 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-sm text-ink-faint">趣味</span>
            <ul aria-label="趣味" className="flex flex-wrap gap-x-3 gap-y-1 text-ink">
              {aboutMe.interests.map((interest) => (
                <li
                  key={interest}
                  className="after:ml-3 after:text-accent-2 after:content-['·'] last:after:content-none"
                >
                  {interest}
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-1">
            <NextLink href="/" className={ARROW_LINK_CLASS}>
              ブログを読む
              <span aria-hidden="true" className={ARROW_CLASS}>
                →
              </span>
            </NextLink>
            <ul className="flex items-center gap-5">
              {SOCIAL_LINKS.map(({ href, label, Icon }) => (
                <li key={label}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-2 text-sm text-ink-muted underline decoration-transparent underline-offset-[6px] transition-[color,text-decoration-color] duration-200 hover:text-ink hover:decoration-border-strong focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
                  >
                    <Icon size={16} aria-hidden="true" />
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <FadeIn eager delay={120}>
          <HeroStage />
        </FadeIn>
      </div>
    </section>
  )
}
