import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getTheme } from "@themes"
import { getRegion } from "@lib/data/regions"
import { listProducts } from "@lib/data/products"
import ProductPreview from "@modules/products/components/product-preview"
import { notFound } from "next/navigation"
import Hero from "@modules/home/components/hero"

export const dynamic = "force-dynamic"
export default async function Home({ params }: { params: Promise<{ countryCode: string }> }) {
  const theme = getTheme()
  const { countryCode } = await params
  const region = await getRegion(countryCode)
  if (!region) notFound()
  const { response: { products } } = await listProducts({ countryCode, queryParams: { limit: 8, order: "-created_at" } })
  return <><Hero /><section className="content-container py-12">
    <h1 className="text-3xl mb-3">{theme.home?.featuredTitle ?? "Featured products"}</h1>
    <p className="mb-8">{theme.home?.featuredSubtitle ?? theme.hero.subtitle}</p>
    <div className="grid grid-cols-2 small:grid-cols-3 gap-4 small:gap-8">
      {products.slice(0,8).map(product => <ProductPreview key={product.id} product={product} region={region} />)}
    </div>
    <LocalizedClientLink href="/store" className="inline-block mt-8 underline">View all products</LocalizedClientLink>
  </section></>
}
