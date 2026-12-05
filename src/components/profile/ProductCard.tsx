import Image from "next/image"
import type { Product } from "@/lib/products"
import { TECH_ITEM_CLASS, TECH_LIST_CLASS } from "./profileStyles"

interface ProductCardProps {
  product: Product
  onSelect: () => void
}

export default function ProductCard({ product, onSelect }: ProductCardProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-border bg-surface text-left transition-[border-color] duration-200 hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-surface-hover">
        <Image
          src={product.thumbnail}
          alt={product.title}
          fill
          className="object-cover"
          sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
        />
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <h3 className="font-body text-lg font-bold text-ink">{product.title}</h3>

        {product.description && (
          <p className="line-clamp-2 text-sm text-ink-muted">{product.description}</p>
        )}

        <ul aria-label="使った技術" className={`mt-auto pt-1 ${TECH_LIST_CLASS}`}>
          {product.techStack.map((tech) => (
            <li key={tech} className={TECH_ITEM_CLASS}>
              {tech}
            </li>
          ))}
        </ul>
      </div>
    </button>
  )
}
