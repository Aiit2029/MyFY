import { HttpTypes } from "@medusajs/types"
import { Heading } from "@modules/common/components/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { detailCopy, type DetailLocale } from "../../detail-copy"
import styles from "../north-product.module.css"

type ProductInfoProps = {
  product: HttpTypes.StoreProduct
  isNorth?: boolean
  brand: string
  locale: DetailLocale
}

const ProductInfo = ({ product, isNorth = false, brand, locale }: ProductInfoProps) => {
  const words = detailCopy[locale]
  if (isNorth) {
    const parts = product.title.match(/^(.+?)(\s+[–—|]\s+)(.+)$/)
    const collection = product.collection
    const material = product.material?.trim()
    return (
      <header id="product-info" className={styles.info}>
        <h1 className={styles.title} data-testid="product-title">
          {parts ? (
            <>{parts[1]}<span className="sr-only">{parts[2]}</span><span className={styles.qualifier}>{parts[3]}</span></>
          ) : product.title}
        </h1>
        {product.subtitle && product.subtitle !== product.title && <p className={styles.subtitle}>{product.subtitle}</p>}
        {(material || collection?.title) && (
          <dl className={styles.facts}>
            {material && <div><dt>{words.material}</dt><dd>{material}</dd></div>}
            {collection?.title && (
              <div>
                <dt>{words.collection}</dt>
                <dd>{collection.handle ? <LocalizedClientLink href={`/collections/${collection.handle}`}>{collection.title}</LocalizedClientLink> : collection.title}</dd>
              </div>
            )}
          </dl>
        )}
      </header>
    )
  }
  return (
    <div id="product-info" className="flex flex-col gap-y-3">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-shop-primary">
        <span>{brand}</span>
        {product.collection?.title && <><span aria-hidden="true">·</span>{product.collection.handle
          ? <LocalizedClientLink href={`/collections/${product.collection.handle}`} className="hover:underline">{product.collection.title}</LocalizedClientLink>
          : <span>{product.collection.title}</span>}</>}
      </div>

      <Heading
        level="h1"
        className="font-shop-heading break-words text-2xl small:text-3xl leading-snug text-grey-90 font-normal"
        data-testid="product-title"
      >
        {product.title}
      </Heading>

      {product.subtitle && product.subtitle !== product.title && <p className="text-sm text-grey-60 leading-relaxed">{product.subtitle}</p>}
    </div>
  )
}

export default ProductInfo
