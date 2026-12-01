import {
  sanitizeDescription,
  hasDescriptionHtml,
  localMediaOrigins,
} from "@lib/util/sanitize-description"
import React, { Suspense } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import VariantImageGallery from "@modules/products/components/image-gallery/variant-image-gallery"
import ProductActions from "@modules/products/components/product-actions"
import ProductOnboardingCta from "@modules/products/components/product-onboarding-cta"
import ProductTabs from "@modules/products/components/product-tabs"
import RelatedProducts from "@modules/products/components/related-products"
import FlagshipEditorial from "@modules/products/components/flagship-editorial"
import ProductInfo from "@modules/products/templates/product-info"
import SkeletonRelatedProducts from "@modules/skeletons/templates/skeleton-related-products"
import { notFound } from "next/navigation"
import { HttpTypes } from "@medusajs/types"
import { getTheme } from "@themes"
import { getShopLanguage } from "@lib/market/server"
import { isCheckoutPaused } from "@lib/checkout/availability"
import { detailCopy } from "../detail-copy"
import styles from "./north-product.module.css"

const FLAGSHIP_HANDLE =
  "danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room"

type ProductTemplateProps = {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  countryCode: string
}

const ProductTemplate = async ({
  product,
  region,
  countryCode,
}: ProductTemplateProps) => {
  if (!product || !product.id) {
    return notFound()
  }

  const allowedHttpOrigins = localMediaOrigins(
    process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL
  )
  const theme = getTheme()
  const isNorth = theme.id === "forlz-north"
  const isFlagship = isNorth && product.handle === FLAGSHIP_HANDLE
  const locale = isNorth || theme.id === "forlz-craft" ? await getShopLanguage(countryCode) : "en"
  const words = detailCopy[locale]
  const cleanedDescription = product.description ?? ""
  const gallery = <VariantImageGallery product={product} />
  const info = <ProductInfo product={product} isNorth={isNorth} brand={theme.storeName} locale={locale} />
  const buying = (
    <>
      <ProductOnboardingCta />
      <ProductActions product={product} region={region} checkoutPaused={isCheckoutPaused()} />
      <ProductTabs product={product} flagship={isFlagship} locale={locale} />
    </>
  )

  return (
    <div className={isNorth ? styles.surface : "bg-white text-grey-90 min-w-0 max-w-full overflow-x-clip pb-32 small:pb-0"}>
      {/* Breadcrumb Bar */}
      <div className={isNorth ? styles.crumbBand : "border-b border-shop-border/60 bg-shop-bg/50"}>
        <nav
          aria-label={words.breadcrumb}
          className={isNorth ? `${styles.inner} ${styles.crumbs}` : "content-container py-3 flex items-center gap-2 text-xs text-grey-50 overflow-x-auto whitespace-nowrap"}
        >
          <LocalizedClientLink href="/" className="hover:text-shop-primary">
            {words.home}
          </LocalizedClientLink>
          <span aria-hidden="true">/</span>
          <LocalizedClientLink href="/store" className="hover:text-shop-primary">
            {isNorth ? words.lights : words.catalog}
          </LocalizedClientLink>
          <span aria-hidden="true">/</span>
          <span className="text-grey-90 font-medium truncate" aria-current="page">{product.title}</span>
        </nav>
      </div>

      {/* Main Split PDP Gallery + Sticky Buy Box */}
      <div
        className={isNorth ? `${styles.inner} ${styles.main}` : "content-container grid grid-cols-1 small:grid-cols-[minmax(0,1.18fr)_minmax(0,0.82fr)] gap-10 small:gap-14 py-8 small:py-12 relative items-start"}
        data-testid="product-container"
      >
        {isNorth ? (
          <>
            {info}
            <div className={styles.gallery}>{gallery}</div>
            <div className={styles.buying}>{buying}</div>
          </>
        ) : (
          <>
            <div className="w-full min-w-0 relative">{gallery}</div>
            <div className="flex flex-col min-w-0 w-full gap-y-6 small:sticky small:top-24">
              {info}
              {buying}
            </div>
          </>
        )}
      </div>

      {/* Flagship Editorial Showcase OR Enhanced Sanitized Rich Description */}
      {isFlagship && locale === "en" ? (
        <div className={styles.editorial}><FlagshipEditorial /></div>
      ) : cleanedDescription.trim() ? (
        <section
          className={isNorth ? styles.document : "border-t border-shop-border bg-shop-bg/35 py-12 small:py-16 min-w-0"}
          aria-label={words.description}
        >
          <div className={isNorth ? styles.inner : "content-container"}>
            {isNorth ? (
              <h2 className={styles.detailTitle}>{words.fixtureDetails}</h2>
            ) : (
              <div className="max-w-4xl mx-auto">
                <h2 className="font-shop-heading mb-8 text-2xl small:text-3xl font-normal text-grey-90">
                  {words.details}
                </h2>
              </div>
            )}
            {hasDescriptionHtml(cleanedDescription) ? (
              <div
                className="product-description"
                data-testid="product-description"
                dangerouslySetInnerHTML={{
                  __html: sanitizeDescription(cleanedDescription, {
                    allowedHttpOrigins,
                  }),
                }}
              />
            ) : (
              <div
                className="product-description whitespace-pre-line"
                data-testid="product-description"
              >
                {cleanedDescription}
              </div>
            )}
          </div>
        </section>
      ) : null}

      {/* Related Fixtures */}
      <div
        className={isNorth ? `${styles.inner} ${styles.related}` : "content-container py-16 small:py-24"}
        data-testid="related-products-container"
      >
        <Suspense fallback={<SkeletonRelatedProducts />}>
          <RelatedProducts product={product} countryCode={countryCode} />
        </Suspense>
      </div>
    </div>
  )
}

export default ProductTemplate
