import type { HttpTypes } from "@medusajs/types"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { detailCopy, type DetailLocale } from "../../detail-copy"

type Props = { product: HttpTypes.StoreProduct; locale: DetailLocale; flagship: boolean }

export default function ProductTabs({ product, locale, flagship }: Props) {
  const words = detailCopy[locale]
  const facts: [string, string][] = []
  const material = product.material?.trim() || (flagship ? words.flagshipMaterial : "")
  if (material) facts.push([words.material, material])
  const finish = product.options?.find(option => /^(finish|surface finish|oberfläche|表面处理)$/i.test(option.title?.trim() ?? ""))
  const values = Array.from(new Set((finish?.values ?? []).map(option => option.value?.trim()).filter(Boolean)))
  if (values.length) facts.push([words.finish, values.join(locale === "zh" ? "、" : ", ")])
  const sizes = [product.length, product.width, product.height]
  const unit = product.metadata?.dimension_unit
  if (typeof unit === "string" && ["mm", "cm", "m", "in"].includes(unit) && sizes.every(size => typeof size === "number" && Number.isFinite(size) && size > 0)) facts.push([words.dimensions, `${sizes.join(" × ")} ${unit}`])
  if (typeof product.weight === "number" && Number.isFinite(product.weight) && product.weight > 0) facts.push([words.weight, `${product.weight.toLocaleString(locale)} g`])
  if (flagship) facts.push([words.source, words.flagshipSource], [words.voltage, "110–240 V"], [words.diameter, "Ø 30 cm / Ø 50 cm"], [words.cord, words.flagshipCord], [words.coverage, words.flagshipWarranty])

  const linkClass = "inline-block underline font-medium text-shop-primary pt-1"
  const blocks = [
    { heading: words.specs, body: facts.length ? <dl className="grid grid-cols-2 gap-x-6 gap-y-4">{facts.map(([label, value]) => <div key={label}><dt className="font-semibold text-grey-90">{label}</dt><dd>{value}</dd></div>)}</dl> : <p>{words.noSpecs}</p> },
    { heading: words.shipping, body: <><p>{words.shippingText}</p><LocalizedClientLink href="/shipping" className={linkClass}>{words.shippingLink}</LocalizedClientLink></> },
    { heading: words.returns, body: <><p>{words.returnsText}</p><div className="flex flex-wrap gap-4"><LocalizedClientLink href="/returns" className={linkClass}>{words.returnLink}</LocalizedClientLink><LocalizedClientLink href="/warranty" className={linkClass}>{words.warrantyLink}</LocalizedClientLink></div></> },
    { heading: words.care, body: <p>{words.careText}</p> },
  ]
  return <div className="w-full pt-2">{blocks.map(({ heading, body }, index) => <details key={heading} open={index === 0} className="border-grey-20 border-t last:border-b px-1 py-3">
    <summary className="cursor-pointer py-1 text-sm font-semibold text-grey-90">{heading}</summary>
    <div className="text-xs leading-6 py-3 text-grey-70 space-y-2">{body}</div>
  </details>)}</div>
}
