import { getAllProducts } from "@/lib/products"
import ProductsGrid from "./ProductsGrid"

export default async function Products() {
  const products = await getAllProducts()

  return (
    <section id="products" data-scroll-stop="section" className="scroll-mt-20 border-t border-border py-20 md:py-28">
      <div className="mx-auto max-w-6xl px-4 md:px-8">
        <ProductsGrid products={products} />
      </div>
    </section>
  )
}
