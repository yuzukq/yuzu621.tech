import NextLink from "next/link"
import MobileNav from "./MobileNav"

const NAV_ITEMS = [
  { href: "#keyboard", label: "Keyboard" },
  { href: "#products", label: "Products" },
  { href: "#tech-stack", label: "Tech Stack" },
  { href: "/", label: "Blog" },
]

export default function ProfileHeader() {
  return (
    <header
      data-profile-header
      className="sticky top-0 z-40 border-b border-border bg-bg/70 backdrop-blur-md transition-[background-color,border-color] duration-300"
    >
      <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-4 md:px-8">
        <NextLink
          href="#hero"
          className="font-display text-lg font-bold tracking-tight text-ink transition-opacity duration-200 hover:opacity-80"
        >
          Yuzu
        </NextLink>

        {/* 高さはモバイルのメニューボタンと同じ h-10。ヘッダーの高さを各セクションの止まり位置の余白
            (scroll-mt-[4.5rem])に揃えるため、ボタンを外しても縮めない */}
        <nav className="ml-auto hidden h-10 items-center gap-1 md:flex">
          {NAV_ITEMS.map((item) => (
            <NextLink
              key={item.href}
              href={item.href}
              className="rounded-lg px-3 py-2 text-sm text-ink-muted transition-colors duration-200 hover:text-ink"
            >
              {item.label}
            </NextLink>
          ))}
        </nav>

        <MobileNav items={NAV_ITEMS} />
      </div>
    </header>
  )
}
