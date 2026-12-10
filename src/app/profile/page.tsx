import fs from "node:fs"
import path from "node:path"
import type { Metadata } from "next"
import Footer from "@/components/layouts/Footer"
import ThemeSync from "@/components/ThemeSync"
import ScrollGlide from "@/components/profile/ScrollGlide"
import ProfileHeader from "@/components/profile/ProfileHeader"
import Hero from "@/components/profile/Hero"
import Keyboard from "@/components/profile/Keyboard"
import Products from "@/components/profile/Products"
import TechStack from "@/components/profile/TechStack"
import Outro from "@/components/profile/Outro"
import StageProvider from "@/components/stage/StageProvider"
import { getAllProducts } from "@/lib/products"
import {
  SITE_NAME,
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE_PATH,
  buildPersonJsonLd,
  jsonLdScriptProps,
} from "@/lib/seo"

// sameAs は実在の連絡先(Hero/Footerと同一URL)のみ。mailto はプロフィールURLではないため含めない
const SAME_AS = ["https://github.com/yuzukq", "https://discord.gg/8HPdqbZF"]

export const metadata: Metadata = {
  title: "Profile",
  description: DEFAULT_DESCRIPTION,
  alternates: { canonical: "/profile" },
  openGraph: {
    type: "website",
    locale: "ja_JP",
    siteName: SITE_NAME,
    title: `Profile | ${SITE_NAME}`,
    description: DEFAULT_DESCRIPTION,
    url: "/profile",
    images: [{ url: DEFAULT_OG_IMAGE_PATH }],
  },
  twitter: {
    card: "summary_large_image",
    title: `Profile | ${SITE_NAME}`,
    description: DEFAULT_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE_PATH],
  },
}

// 読込進捗(展開後のバイト数)の分母。ビルド時に実ファイルから取り、差し替え時の更新漏れを防ぐ
const FALLBACK_MODEL_BYTES = 13_316_748

function readModelBytes(): number {
  try {
    return fs.statSync(path.join(process.cwd(), "public/models/avatar.vrm")).size
  } catch {
    return FALLBACK_MODEL_BYTES
  }
}

export default async function ProfilePage() {
  const personJsonLd = buildPersonJsonLd({ sameAs: SAME_AS })
  const products = await getAllProducts()

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <ThemeSync />
      <ScrollGlide />
      <script {...jsonLdScriptProps(personJsonLd)} />
      {/* 幕は3Dが上げる。JSが動かなければ上げる役がいないので最初から出さない */}
      <noscript>
        <style>{`.curtain{display:none!important}`}</style>
      </noscript>
      <StageProvider modelBytes={readModelBytes()} productThumbnails={products.map((p) => p.thumbnail)}>
        <ProfileHeader />
        {/* 背後の3Dの舞台(z-0)より手前に置く */}
        <main className="relative z-[1] flex-1">
          <Hero />
          <Keyboard />
          <Products />
          <TechStack />
          <Outro />
        </main>
        <div className="relative z-[1]">
          <Footer />
        </div>
      </StageProvider>
    </div>
  )
}
