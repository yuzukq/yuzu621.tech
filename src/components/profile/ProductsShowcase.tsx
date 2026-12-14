"use client"

import { useEffect, useRef, useState } from "react"
import StageSlot from "@/components/stage/StageSlot"
import { useStage } from "@/components/stage/StageProvider"
import type { Product } from "@/lib/products"
import SectionHeading from "./SectionHeading"
import ScrollStopMarkers from "./ScrollStopMarkers"
import { ARROW_CLASS, ARROW_LINK_CLASS, TECH_ITEM_CLASS, TECH_LIST_CLASS } from "./profileStyles"

// 1プロダクトあたりのスクロール量。アバターが棚から取って手渡すまでの演技(約3秒)を
// 見届けられる長さにする
const VH_PER_PRODUCT = 70
// 境界ちょうどで往復スクロールされた時に演技が連打されるのを防ぐ(1プロダクト=1とした比率)
const BOUNDARY_HYSTERESIS = 0.08

interface ProductsShowcaseProps {
  products: Product[]
  onSelect: (product: Product) => void
}

export default function ProductsShowcase({ products, onSelect }: ProductsShowcaseProps) {
  const stage = useStage()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const dockRefs = useRef<Array<HTMLDivElement | null>>([])
  const [index, setIndex] = useState(0)
  const indexRef = useRef(0)
  const inputs = stage?.inputs

  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper || !inputs) return

    let frame = 0
    function update() {
      frame = 0
      if (!wrapper || !inputs) return
      const rect = wrapper.getBoundingClientRect()
      const pinnedDistance = wrapper.offsetHeight - window.innerHeight
      const progress = pinnedDistance > 0 ? Math.min(Math.max(-rect.top / pinnedDistance, 0), 1) : 0
      const float = progress * products.length
      const raw = Math.min(Math.floor(float), products.length - 1)
      const prev = indexRef.current
      let next = prev
      if (raw > prev) next = raw - prev > 1 || float - raw >= BOUNDARY_HYSTERESIS ? raw : prev
      else if (raw < prev) next = prev - raw > 1 || prev - float >= BOUNDARY_HYSTERESIS ? raw : prev
      if (next !== prev) {
        indexRef.current = next
        setIndex(next)
      }
      inputs.productStep.current = indexRef.current
      inputs.productDock.current = dockRefs.current[indexRef.current] ?? null
    }
    function onScrollOrResize() {
      if (frame === 0) frame = requestAnimationFrame(update)
    }

    update()
    window.addEventListener("scroll", onScrollOrResize, { passive: true })
    window.addEventListener("resize", onScrollOrResize)
    return () => {
      window.removeEventListener("scroll", onScrollOrResize)
      window.removeEventListener("resize", onScrollOrResize)
      if (frame !== 0) cancelAnimationFrame(frame)
      inputs.productDock.current = null
    }
  }, [inputs, products.length])

  return (
    <div
      ref={wrapperRef}
      data-products-showcase
      data-scroll-stop="section"
      className="relative"
      style={{ height: `calc(${products.length * VH_PER_PRODUCT}vh + 100dvh)` }}
    >
      <ScrollStopMarkers count={products.length} vhPerStep={VH_PER_PRODUCT} />
      <div data-stage-await className="sticky top-0 flex h-dvh flex-col overflow-hidden pt-20">
        <div className="shrink-0">
          <SectionHeading en="Products" title="制作物" />
          <p className="wrap-phrase mt-6 text-ink-muted">
            これまでに開発したプロダクトを、ひとつずつ手渡しでご紹介します。
          </p>
        </div>

        <div className="flex flex-1 items-center">
          <div className="grid w-full grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] items-center gap-10">
            <StageSlot id="products" className="h-[62dvh] w-full" />

            <div className="relative h-[min(64dvh,34rem)]">
              {products.map((product, i) => {
                const active = i === index
                return (
                  <article
                    key={product.id}
                    aria-hidden={!active}
                    className={`absolute inset-0 flex flex-col transition-[opacity,transform] duration-500 ease-out ${
                      active ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0"
                    }`}
                  >
                    {/* 3Dのパネルがここへ飛んできて収まる。canvasが背後にあるため枠の中は透明にしておく */}
                    <div
                      ref={(el) => {
                        dockRefs.current[i] = el
                      }}
                      className="relative aspect-video w-full rounded-2xl border border-border-strong"
                    />
                    {/* 枠で囲わず、地の色だけ敷く(背後の3Dが透けると読みにくい) */}
                    <div className="mt-4 flex flex-1 flex-col gap-3 bg-bg py-2">
                      <div className="flex items-baseline justify-between gap-4">
                        <h3 className="font-body text-xl font-bold text-ink">{product.title}</h3>
                        <span className="shrink-0 font-mono text-xs text-ink-faint">
                          {String(i + 1).padStart(2, "0")} / {String(products.length).padStart(2, "0")}
                        </span>
                      </div>
                      {product.description && (
                        <p className="line-clamp-2 text-sm text-ink-muted">{product.description}</p>
                      )}
                      <ul aria-label="使った技術" className={TECH_LIST_CLASS}>
                        {product.techStack.map((tech) => (
                          <li key={tech} className={TECH_ITEM_CLASS}>
                            {tech}
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        tabIndex={active ? 0 : -1}
                        onClick={() => onSelect(product)}
                        className={`mt-auto self-start ${ARROW_LINK_CLASS}`}
                      >
                        詳しく見る
                        <span aria-hidden="true" className={ARROW_CLASS}>
                          →
                        </span>
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
