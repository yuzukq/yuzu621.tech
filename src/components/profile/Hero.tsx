import { FaDiscord, FaGithub } from "react-icons/fa"
import { aboutMe } from "@/data/aboutme"
import HeroStage from "./HeroStage"
import FadeIn from "./FadeIn"

// Footer.tsx と同じ実在の連絡先URLを使う(プロフィールのリンク切れ防止のため勝手に増やさない)
const SOCIAL_LINKS = [
  { href: "https://github.com/yuzukq", label: "GitHub", Icon: FaGithub },
  { href: "https://discord.gg/8HPdqbZF", label: "Discord", Icon: FaDiscord },
]

export default function Hero() {
  return (
    <section
      id="hero"
      className="relative flex min-h-[calc(100dvh-4.5rem)] scroll-mt-20 snap-start items-center overflow-hidden"
    >
      <div className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 py-10 md:grid-cols-[1.1fr_1fr] md:gap-10 md:px-8 md:py-16">
        {/* テキストはフェードさせない: LCP要素になり、フェードがあると Lighthouse の
            シミュレーションで LCP が three.js/VRM の初期化完了まで遅れる。
            イントロ中だけJSが付ける属性で隠す(globals.css) */}
        <div data-hero-copy>
          <span className="block font-display text-xs font-medium uppercase tracking-[0.3em] text-accent">
            Profile <span className="text-ink-faint">/ hello, world</span>
          </span>
          <h1 className="mt-4 text-balance font-display text-[clamp(3.25rem,10vw,7rem)] font-bold leading-[0.95] tracking-[-0.03em] text-ink">
            Yuzu
          </h1>
          <p className="mt-5 text-lg text-ink-muted md:text-xl">
            Computer Science Student / VR Enthusiast
          </p>

          <ul className="mt-6 flex flex-wrap gap-2">
            {aboutMe.interests.map((interest) => (
              <li
                key={interest}
                className="rounded-full border border-border bg-surface/60 px-3 py-1 font-mono text-xs text-ink-muted backdrop-blur-sm"
              >
                <span aria-hidden="true" className="text-accent-2">
                  #
                </span>
                {interest}
              </li>
            ))}
          </ul>

          <div className="mt-8 flex items-center gap-4">
            {SOCIAL_LINKS.map(({ href, label, Icon }) => (
              <a
                key={label}
                href={href}
                target={href.startsWith("http") ? "_blank" : undefined}
                rel={href.startsWith("http") ? "noopener noreferrer" : undefined}
                aria-label={label}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface/60 text-ink-muted backdrop-blur-sm transition-colors duration-200 hover:border-border-strong hover:text-accent"
              >
                <Icon size={18} />
              </a>
            ))}
          </div>
        </div>

        <FadeIn eager delay={120}>
          <HeroStage />
        </FadeIn>
      </div>
    </section>
  )
}
