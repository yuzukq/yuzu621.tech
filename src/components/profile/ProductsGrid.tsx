"use client"

import { useState } from "react"
import { createPortal } from "react-dom"
import { useStage } from "@/components/stage/StageProvider"
import type { Product } from "@/lib/products"
import FadeIn from "./FadeIn"
import ProductCard from "./ProductCard"
import ProductDetailOverlay from "./ProductDetailOverlay"
import ProductsShowcase from "./ProductsShowcase"
import SectionHeading from "./SectionHeading"

interface ProductsGridProps {
  products: Product[]
}

// アバターが手渡す演出は lg 以上かつ演出ありの時だけ。SSR/初回CSRは常にグリッドを描画し、
// no-js やクローラーにも全プロダクトがそのまま届くようにする
export default function ProductsGrid({ products }: ProductsGridProps) {
  const stage = useStage()
  const [selected, setSelected] = useState<Product | null>(null)
  const showcase = stage?.mode === "live" && stage.isWide && products.length > 0

  return (
    <>
      {showcase ? (
        <ProductsShowcase products={products} onSelect={setSelected} />
      ) : (
        <>
          <SectionHeading eyebrow="Products" title="制作物" />
          <p className="wrap-phrase mt-6 text-ink-muted">
            これまでに開発したプロダクトをご紹介します。各カードをクリックすると詳細情報をご確認いただけます。
          </p>
          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {products.map((product, index) => (
              <FadeIn key={product.id} delay={index * 100}>
                <ProductCard product={product} onSelect={() => setSelected(product)} />
              </FadeIn>
            ))}
          </div>
        </>
      )}

      {/* main は3Dの舞台より手前に出すため z-index を持つ。その内側に置くと、モーダルの
          z-index がヘッダーより下に閉じ込められるので body 直下へ出す */}
      {selected &&
        createPortal(<ProductDetailOverlay product={selected} onClose={() => setSelected(null)} />, document.body)}
    </>
  )
}
