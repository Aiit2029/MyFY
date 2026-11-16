import { getRegion } from "@lib/data/regions"
import { listProducts } from "@lib/data/products"
import ProductPreview from "@modules/products/components/product-preview"
import { notFound } from "next/navigation"
import Hero from "@modules/home/components/hero"

export const dynamic = "force-dynamic"
export default async function Home({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const region = await getRegion(countryCode)
  if (!region) notFound()
  const { response: { products } } = await listProducts({ countryCode, queryParams: { limit: 100 } })
  return <><Hero /><section className="content-container py-12">
    <h1 className="text-3xl mb-3">TEST catalog</h1>
    <p className="mb-8">Synthetic products · USD · Manual payment</p>
    <div className="grid grid-cols-2 small:grid-cols-3 gap-8">
      {products.map(product => <ProductPreview key={product.id} product={product} region={region} />)}
    </div>
  </section></>
}
