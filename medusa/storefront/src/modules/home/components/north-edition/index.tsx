import type { HttpTypes } from "@medusajs/types"
import Image from "next/image"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import ProductPreview from "@modules/products/components/product-preview"
import { convertToLocale } from "@lib/util/money"
import { northEdit, startingAmount } from "./edit"
import styles from "./north-edition.module.css"

const families = [
  { id: "pendant", title: "Pendants", drawing: "M30 2v7m-3 0h6v3h-6zM12 22c1-5 9-10 18-10s17 5 18 10H12Zm6 3h24m-20 3h16m-12 3h8" },
  { id: "ceiling", title: "Ceiling lights", drawing: "M12 5h36M25 8h10v3H25zM9 16c4-3 12-5 21-5s17 2 21 5v4c-4 3-12 5-21 5S13 23 9 20v-4Zm0 0c4 3 12 5 21 5s17-2 21-5" },
  { id: "wall", title: "Wall lights", drawing: "M13 10v18m3-15v12m0-6 15-5 4 3m-6 0 7-4 7 8-11 7-4-9Zm3 11 11-7" },
  { id: "table", title: "Table & objects", drawing: "M15 20a15 14 0 0 1 30 0H15Zm13 3v7m4-7v7m-10 3h16l-3-3H25l-3 3Z" },
]

function Arrow() {
  return <span aria-hidden="true">↗</span>
}

export default function NorthEdition({ products, region }: { products: HttpTypes.StoreProduct[]; region: HttpTypes.StoreRegion }) {
  const { signature, collection } = northEdit(products)
  const amount = startingAmount(signature?.variants, region.currency_code)
  const price = amount === null ? null : convertToLocale({ amount, currency_code: region.currency_code })

  return (
    <div className={styles.edition}>
      <section className={styles.spread} aria-labelledby="north-edition-title">
        <h1 id="north-edition-title" className={styles.title}>Light for<br />{" "}<em>long dinners.</em></h1>
        <div className={styles.introduction}>
          <p>{signature ? "Layered shades draw the light down to the table. Take a closer look at our Danish design pendant, then choose a size and finish." : "From a pendant above the table to a light beside the bed, find the shape that suits your room."}</p>
          <div className={styles.actions}>
            <LocalizedClientLink href={signature ? `/products/${signature.handle}` : "/store"} className={styles.button}>
              {signature ? "Explore the pendant" : "Shop all lighting"} <Arrow />
            </LocalizedClientLink>
            {signature && <LocalizedClientLink href="/store" className={styles.textLink}>Shop all lighting</LocalizedClientLink>}
          </div>
        </div>
        <figure className={styles.plate}>
          <div className={styles.photo}>
            <Image src="/themes/forlz-north/pendant-dining-room.jpg" alt="A white, layered pendant hangs above a dining table set beside a mountain-facing window at dusk." fill priority sizes="(max-width: 760px) 100vw, 57vw" />
          </div>
          <figcaption><span>{signature ? "Danish design pendant" : "Layered pendant in a dining room"}</span>{price && <span>From {price}</span>}</figcaption>
        </figure>
      </section>

      <nav className={styles.families} aria-label="Shop by fixture type">
        {families.map(family => (
          <LocalizedClientLink key={family.id} href={`/store?category=${family.id}`}>
            <svg viewBox="0 0 60 36" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"><path d={family.drawing} /></svg>
            <span>{family.title}</span><Arrow />
          </LocalizedClientLink>
        ))}
      </nav>

      {collection.length > 0 && <section className={styles.selection} aria-labelledby="north-collection-title">
        <div className={styles.sectionHead}>
          <h2 id="north-collection-title">From the collection</h2>
          <LocalizedClientLink href="/store" className={styles.textLink}>See all lighting <Arrow /></LocalizedClientLink>
        </div>
        <div className={styles.items}>{collection.map(product => <ProductPreview key={product.id} product={product} region={region} />)}</div>
      </section>}

      <aside className={styles.guide} aria-labelledby="north-guide-title">
        <div><h2 id="north-guide-title">Before you order</h2><p>Check delivery times, return conditions and what your warranty covers.</p></div>
        <div className={styles.guideLinks}>{[["Shipping", "/shipping"], ["Returns", "/returns"], ["Warranty", "/warranty"]].map(([title, href]) => <LocalizedClientLink href={href} key={href}>{title} <Arrow /></LocalizedClientLink>)}</div>
      </aside>
    </div>
  )
}
