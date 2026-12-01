import Image from "next/image"
import type { CSSProperties, ReactNode } from "react"
import type { Catalog } from "./catalog"
import type { Design, Locale, Section, Site } from "./design"
import { labels } from "./labels"
import styles from "./home.module.css"

type Props = { design: Design; site: Site; locale: Locale; countryCode: string; catalog: Catalog; preview?: boolean }

function accentInk(hex: string) {
  const channels = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4)
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722 > .179 ? "#000000" : "#ffffff"
}

export default function StudioHome({ design, site, locale, countryCode, catalog, preview = false }: Props) {
  const copy = design.copy[locale]
  const words = labels[locale]
  const money = /^[A-Z]{3}$/.test(catalog.currency) ? new Intl.NumberFormat(locale, { style: "currency", currency: catalog.currency }) : null
  const style = { "--studio-accent": design.accent, "--studio-on-accent": accentInk(design.accent) } as CSSProperties
  const link = (path: string, children: ReactNode, className: string) => preview
    ? <span className={className}>{children}</span>
    : <a className={className} href={`/${countryCode}${path === "/" ? "" : path}`}>{children}</a>

  const blocks: Record<Section, () => ReactNode> = {
    hero: () => <section className={`${styles.hero} ${design.heroImage ? styles.hasImage : styles.noImage}`} aria-labelledby="studio-title">
      <div className={styles.intro}>
        <h1 id="studio-title">{copy.title}</h1>
        <p>{copy.description}</p>
        {link(design.heroHref, copy.cta, styles.cta)}
      </div>
      {design.heroImage && <div className={styles.heroPhoto}>
        <Image src={design.heroImage} alt="" fill unoptimized loading="eager" fetchPriority="high" sizes="(max-width: 720px) 100vw, 54vw" />
      </div>}
    </section>,
    categories: () => <section className={styles.categories} aria-labelledby="studio-categories">
      <h2 id="studio-categories">{words.categories}</h2>
      {catalog.categories.length > 0 ? <ul className={styles.list}>{catalog.categories.map(category => <li key={category.href}>{link(category.href, category.name, styles.textLink)}</li>)}</ul>
        : <p>{catalog.available ? words.noCategories : words.missing}</p>}
    </section>,
    collection: () => <section className={styles.collection} aria-labelledby="studio-collection">
      <div className={styles.sectionHead}><h2 id="studio-collection">{copy.collectionTitle}</h2>{link("/store", words.collectionLink, styles.textLink)}</div>
      {catalog.items.length > 0 ? <ul className={styles.products}>{catalog.items.map(item => <li key={item.id}>
        {link(item.href, <>
          <div className={styles.productPhoto}>{item.image
            ? <Image src={item.image} alt="" fill unoptimized sizes="(max-width: 720px) 46vw, (max-width: 1040px) 30vw, 23vw" />
            : <span>{words.noPhoto}</span>}</div>
          <h3>{item.title}</h3>
          <p>{item.amount !== null && money ? `${item.varies ? words.from + " " : ""}${money.format(item.amount)}` : words.unavailable}</p>
        </>, styles.card)}
      </li>)}</ul> : <p className={styles.empty}>{catalog.available ? words.empty : words.missing}</p>}
    </section>,
    guide: () => <aside className={styles.guide} aria-labelledby="studio-guide">
      <div><h2 id="studio-guide">{words.guide}</h2><p>{words.guideText}</p></div>
      <ul className={styles.list}>{([ ["/shipping", words.shipping], ["/returns", words.returns], ["/warranty", words.warranty] ] as const).map(([path, label]) => <li key={path}>{link(path, label, styles.textLink)}</li>)}</ul>
    </aside>,
  }
  return <div lang={locale} className={styles.home} data-studio-site={site} style={style}>
    {!design.sections.includes("hero") && <h1 className={styles.srOnly}>{copy.title}</h1>}
    {design.navigation.length > 0 && <nav className={styles.shortcuts} aria-label={words.shortcuts}>
      <span>{words.shortcuts}</span><ul className={styles.list}>{design.navigation.map((item, index) => <li key={`${item.href}-${index}`}>{link(item.href, item.labels[locale], styles.textLink)}</li>)}</ul>
    </nav>}
    {design.sections.map(block => <div className={styles.stage} key={block}>{blocks[block]()}</div>)}
  </div>
}
