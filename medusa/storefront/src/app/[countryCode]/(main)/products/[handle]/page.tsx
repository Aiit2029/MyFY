import { getTheme } from "@themes"
import { Metadata } from "next"
import { notFound } from "next/navigation"
import { listProducts } from "@lib/data/products"
import { getRegion } from "@lib/data/regions"
import ProductTemplate from "@modules/products/templates"
import { productCopy, productImages } from "@lib/seo/product"
import {
  buildProductStructuredData,
  toJsonLd,
} from "@lib/util/product-structured-data"
import { getSiteOrigin } from "@lib/util/site"

type Props = {
  params: Promise<{ countryCode: string; handle: string }>
}

export const dynamic = "force-dynamic"

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params
  const { handle } = params
  const region = await getRegion(params.countryCode)

  if (!region) {
    notFound()
  }

  const product = await listProducts({
    countryCode: params.countryCode,
    queryParams: { handle },
  }).then(({ response }) => response.products[0])

  if (!product) {
    notFound()
  }

  const origin = await getSiteOrigin()
  const url = `${origin}/products/${product.handle}`
  const { title, description } = productCopy(product)
  const images = productImages(product)
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: { siteName: getTheme().seoSiteName, title, description, url, type: "website", images },
    twitter: { card: images.length ? "summary_large_image" : "summary", title, description, images },
  }
}

export default async function ProductPage(props: Props) {
  const params = await props.params
  const region = await getRegion(params.countryCode)

  if (!region) {
    notFound()
  }

  const pricedProduct = await listProducts({
    countryCode: params.countryCode,
    queryParams: { handle: params.handle },
  }).then(({ response }) => response.products[0])

  if (!pricedProduct) {
    notFound()
  }

  const origin = await getSiteOrigin()
  // Canonical URLs represent the default region, even on a regional UI page.
  const defaultCountry = process.env.NEXT_PUBLIC_DEFAULT_REGION || "us"
  const seoProduct = params.countryCode === defaultCountry
    ? pricedProduct
    : await listProducts({ countryCode: defaultCountry, queryParams: { handle: params.handle } })
        .then(r => r.response.products[0])
  const structuredData = buildProductStructuredData({
    product: seoProduct || { ...pricedProduct, variants: [] },
    productUrl: `${origin}/products/${pricedProduct.handle}`,
  })

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: toJsonLd(structuredData) }}
      />
      <ProductTemplate
        product={pricedProduct}
        region={region}
        countryCode={params.countryCode}
      />
    </>
  )
}
