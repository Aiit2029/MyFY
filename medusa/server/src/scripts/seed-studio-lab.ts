import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow, createRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { configuredSites, requireChannel } from "../site-studio/sites"

const seedTag = "myfy-site-studio-lab-v1"
const locales = { en: "English", zh: "中文", de: "Deutsch" } as const
const specimens = [
  {
    site: "north", handle: "studio-north-meridian-pendant", sku: "STUDIO-NORTH-MERIDIAN",
    image: "http://127.0.0.1:4911/themes/forlz-north/pendant-dining-room.jpg",
    copy: {
      en: { title: "Meridian Dining Pendant", description: "A low, wide pendant with a brushed brass rim for the dining table." },
      zh: { title: "子午线黄铜餐吊灯", description: "低矮舒展的灯罩配拉丝黄铜饰边，将光线聚拢在餐桌中央。" },
      de: { title: "Meridian Pendelleuchte", description: "Ein flacher, breiter Schirm mit gebürstetem Messingrand für den Esstisch." },
    },
    prices: { usd: 189, eur: 175, cny: 1380 }, orderCurrency: "usd", orderLocale: "en",
  },
  {
    site: "craft", handle: "studio-craft-kiln-table-lamp", sku: "STUDIO-CRAFT-KILN",
    image: "http://127.0.0.1:4912/themes/forlz-craft/logo.svg",
    copy: {
      en: { title: "Kiln Stoneware Table Lamp", description: "A softly curved stoneware base with a natural linen shade." },
      zh: { title: "窑石亚麻陶瓷台灯", description: "弧形粗陶灯座搭配本色亚麻灯罩，适合放在床头或边几。" },
      de: { title: "Kiln Tischleuchte aus Steinzeug", description: "Ein sanft gerundeter Fuß aus Steinzeug mit einem Schirm aus naturfarbenem Leinen." },
    },
    prices: { usd: 118, eur: 109, cny: 860 }, orderCurrency: "eur", orderLocale: "de",
  },
] as const

export function assertStudioLab(env: Record<string, string | undefined>) {
  const deny = () => { throw Error("Studio fixtures require the dedicated loopback lab database") }
  if (env.STUDIO_LAB !== "1" || Object.keys(env).some(key => key !== "DATABASE_URL" && key.endsWith("_DATABASE_URL") && env[key])) deny()
  let url: URL
  try { url = new URL(env.DATABASE_URL ?? "") } catch { return deny() }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" || url.port !== "55439" ||
      url.pathname !== "/myfy_studio_lab" || url.hash || !["", "?sslmode=disable"].includes(url.search)) deny()
}

export default async function seedStudioLab({ container }: ExecArgs) {
  assertStudioLab(process.env)
  const db = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const target = await db.raw("select current_database() as db, inet_server_addr()::text as host, inet_server_port() as port")
  const identity = target.rows[0]
  if (identity?.db !== "myfy_studio_lab" || identity.host !== "127.0.0.1/32" && identity.host !== "127.0.0.1" || identity.port !== 55439) {
    throw Error("Connected database does not match the dedicated studio lab")
  }

  const channels = container.resolve(Modules.SALES_CHANNEL)
  const sites = await configuredSites(process.env, ids => channels.listSalesChannels({ id: ids }, { select: ["id", "is_disabled"], take: 2 }))
  for (const specimen of specimens) requireChannel(sites, specimen.site)

  const regionService = container.resolve(Modules.REGION)
  const regions = await regionService.listRegions({}, { relations: ["countries"] })
  const market = (country: string) => regions.find(region => region.countries.some(item => item.iso_2 === country))
  const us = market("us"), de = market("de"), cn = market("cn")
  if (us?.currency_code !== "usd" || de?.currency_code !== "eur") throw Error("Run the isolated base seed before studio fixtures")
  if (cn && cn.currency_code !== "cny") throw Error("CN already belongs to a different market; nothing was reassigned")
  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const profiles = await fulfillment.listShippingProfiles({ name: "TEST Shipping Profile" }, { take: 2 })
  const stores = container.resolve(Modules.STORE)
  const matches = await stores.listStores({ name: "TEST MyFY" }, { relations: ["supported_currencies", "supported_locales"], take: 2 })
  if (matches.length !== 1 || profiles.length !== 1) throw Error("Isolated base store or shipping profile is missing or ambiguous")
  const store = matches[0]
  const translations = container.resolve(Modules.TRANSLATION)
  const languages = Object.keys(locales) as (keyof typeof locales)[]

  if (!cn) await createRegionsWorkflow(container).run({ input: { regions: [{
    name: "Studio Lab CN", currency_code: "cny", countries: ["cn"], automatic_taxes: false,
    payment_providers: ["pp_system_default"], metadata: { seed: seedTag },
  }] } })
  for (const code of languages) {
    if (!(await translations.listLocales({ code }, { take: 1 })).length) await translations.createLocales({ code, name: locales[code] })
  }
  const currencies = (store.supported_currencies ?? []).map(({ currency_code, is_default }) => ({ currency_code, is_default }))
  const supported = (store.supported_locales ?? []).map(({ locale_code }) => ({ locale_code }))
  const missing = languages.filter(code => !supported.some(locale => locale.locale_code === code))
  if (!currencies.some(currency => currency.currency_code === "cny") || missing.length) {
    if (!currencies.some(currency => currency.currency_code === "cny")) currencies.push({ currency_code: "cny", is_default: false })
    await stores.updateStores(store.id, { supported_currencies: currencies, supported_locales: [...supported, ...missing.map(locale_code => ({ locale_code }))] })
  }
  const [settings] = await translations.listTranslationSettings({ entity_type: "product" }, { take: 1 })
  if (!settings) await translations.createTranslationSettings({ entity_type: "product", fields: ["title", "description"], is_active: true })
  else if (!settings.is_active || ["title", "description"].some(field => !settings.fields.includes(field))) {
    await translations.updateTranslationSettings({ id: settings.id, is_active: true, fields: [...new Set([...settings.fields, "title", "description"])] })
  }

  const products = container.resolve(Modules.PRODUCT), orders = container.resolve(Modules.ORDER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  for (const specimen of specimens) {
    const channel = requireChannel(sites, specimen.site)
    let [product] = await products.listProducts({ handle: specimen.handle }, { relations: ["variants"] })
    if (!product) {
      const { result } = await createProductsWorkflow(container).run({ input: { products: [{
        ...specimen.copy.en, handle: specimen.handle, status: ProductStatus.PUBLISHED,
        metadata: { seed: seedTag, site: specimen.site }, shipping_profile_id: profiles[0].id,
        thumbnail: specimen.image, images: [{ url: specimen.image }], sales_channels: [{ id: channel }],
        options: [{ title: "Edition", values: ["Studio"] }],
        variants: [{ title: "Studio", sku: specimen.sku, manage_inventory: false, options: { Edition: "Studio" },
          prices: Object.entries(specimen.prices).map(([currency_code, amount]) => ({ currency_code, amount })) }],
      }] } })
      product = await products.retrieveProduct(result[0].id, { relations: ["variants"] })
    }
    const variant = product.variants.find(item => item.sku === specimen.sku)
    const { data: linked } = await query.graph({ entity: "product", fields: ["id", "sales_channels.id"], filters: { id: product.id } })
    const assignments = linked[0]?.sales_channels
    if (product.metadata?.seed !== seedTag || product.metadata.site !== specimen.site || !variant || assignments?.length !== 1 || assignments[0]?.id !== channel) {
      throw Error("Sample product identity or exclusive channel does not match; nothing was relinked")
    }
    for (const locale_code of languages) {
      const selector = { reference: "product", reference_id: product.id, locale_code }
      if (!(await translations.listTranslations(selector, { take: 1 })).length) await translations.createTranslations({ ...selector, translations: specimen.copy[locale_code] })
    }
    const email = `studio-${specimen.site}@example.invalid`
    const existing = await db("order").where({ sales_channel_id: channel, email }).whereNull("deleted_at").select("metadata").limit(2)
    if (existing.length > 1 || existing.some(order => order.metadata?.seed !== seedTag)) throw Error("Studio order marker is ambiguous")
    if (!existing.length) await orders.createOrders({
      sales_channel_id: channel, region_id: specimen.orderCurrency === "usd" ? us.id : de.id,
      currency_code: specimen.orderCurrency, locale: specimen.orderLocale, status: "pending", no_notification: true, email,
      metadata: { seed: seedTag, site: specimen.site }, items: [{
        title: specimen.copy[specimen.orderLocale].title, product_title: specimen.copy[specimen.orderLocale].title,
        product_id: product.id, product_handle: specimen.handle, thumbnail: specimen.image,
        variant_id: variant.id, variant_sku: specimen.sku, variant_title: "Studio", quantity: 1, unit_price: specimen.prices[specimen.orderCurrency],
      }],
    })
  }
  console.log("Studio lab fixtures ready: two exclusive products, two unpaid sample orders, three locales and currencies.")
}
