import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow, createInventoryLevelsWorkflow, createProductsWorkflow,
  createRegionsWorkflow, createSalesChannelsWorkflow, createShippingOptionsWorkflow,
  createStockLocationsWorkflow, linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow, updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"

// Serial, additive development seed. Stable TEST names/handles are its natural keys.
// Existing stock/passwords are deliberately preserved on reruns.
export default async function seed({ container }: ExecArgs) {
  const email = process.env.ADMIN_EMAIL
  const password = process.env.ADMIN_PASSWORD
  if (!email || !password) throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required")
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const channels = container.resolve(Modules.SALES_CHANNEL)
  const apiKeys = container.resolve(Modules.API_KEY)
  const regions = container.resolve(Modules.REGION)
  const locations = container.resolve(Modules.STOCK_LOCATION)
  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const products = container.resolve(Modules.PRODUCT)
  const inventory = container.resolve(Modules.INVENTORY)
  const stores = container.resolve(Modules.STORE)
  const users = container.resolve(Modules.USER)
  const auth = container.resolve(Modules.AUTH)

  const shops: { id: string; name: string }[] = []
  for (const name of ["TEST Shop A", "TEST Shop B"]) {
    let [shop] = await channels.listSalesChannels({ name })
    if (!shop) {
      const { result } = await createSalesChannelsWorkflow(container).run({ input: { salesChannelsData: [{ name }] } })
      shop = result[0]
    }
    shops.push(shop)
    let [key] = await apiKeys.listApiKeys({ title: name, type: "publishable" })
    if (!key) {
      const { result } = await createApiKeysWorkflow(container).run({ input: { api_keys: [{ title: name, type: "publishable", created_by: "TEST seed" }] } })
      key = result[0]
    }
    const { data: linked } = await query.graph({ entity: "api_key", fields: ["sales_channels.id"], filters: { id: key.id } })
    const current = (linked[0].sales_channels ?? []).filter((c) => c !== null)
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: {
      id: key.id, add: current.some((c) => c.id === shop.id) ? [] : [shop.id],
      remove: current.filter((c) => c.id !== shop.id).map((c) => c.id),
    } })
    console.log(`${name} publishable key: ${key.token}`)
  }

  const specs = [
    { name: "TEST US", currency_code: "usd", countries: ["us"] },
    { name: "TEST EU", currency_code: "eur", countries: ["de", "fr"] },
  ]
  const paymentProviders =
    process.env.ALIPAY_ENABLED === "false"
      ? ["pp_system_default"]
      : ["pp_system_default", "pp_alipay-sandbox_alipay-sandbox"]
  const seededRegions: { id: string; name: string; currency_code: string }[] = []
  for (const spec of specs) {
    let [region] = await regions.listRegions({ name: spec.name })
    if (!region) {
      const { result } = await createRegionsWorkflow(container).run({ input: { regions: [{ ...spec, automatic_taxes: false, payment_providers: paymentProviders }] } })
      region = result[0]
    }
    seededRegions.push(region)
  }
  let [location] = await locations.listStockLocations({ name: "TEST Warehouse" })
  if (!location) {
    const { result } = await createStockLocationsWorkflow(container).run({ input: { locations: [{ name: "TEST Warehouse", address: { country_code: "us", city: "TEST City", address_1: "TEST Street" } }] } })
    location = result[0]
  }
  // Link.create is not an upsert; inspect existing graph relations before creating.
  const { data: locationGraph } = await query.graph({ entity: "stock_location", fields: ["id", "fulfillment_providers.id", "fulfillment_sets.id", "sales_channels.id"], filters: { id: location.id } })
  const existing = locationGraph[0]
  if (!existing.fulfillment_providers?.some((p) => p?.id === "manual_manual")) {
    await link.create({ [Modules.STOCK_LOCATION]: { stock_location_id: location.id }, [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" } })
  }
  await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: shops.filter((s) => !existing.sales_channels?.some((c) => c?.id === s.id)).map((s) => s.id) } })
  let [profile] = await fulfillment.listShippingProfiles({ name: "TEST Shipping Profile" })
  if (!profile) profile = await fulfillment.createShippingProfiles({ name: "TEST Shipping Profile", type: "default" })
  let [set] = await fulfillment.listFulfillmentSets({ name: "TEST Delivery" }, { relations: ["service_zones"] })
  if (!set) set = await fulfillment.createFulfillmentSets({ name: "TEST Delivery", type: "shipping", service_zones: specs.map((r) => ({ name: r.name, geo_zones: r.countries.map((country_code) => ({ country_code, type: "country" as const })) })) })
  if (!existing.fulfillment_sets?.some((s) => s?.id === set.id)) {
    await link.create({ [Modules.STOCK_LOCATION]: { stock_location_id: location.id }, [Modules.FULFILLMENT]: { fulfillment_set_id: set.id } })
  }
  for (const region of seededRegions) {
    const name = `${region.name} flat rate`
    if ((await fulfillment.listShippingOptions({ name })).length) continue
    await createShippingOptionsWorkflow(container).run({ input: [{
      name, price_type: "flat", provider_id: "manual_manual",
      service_zone_id: set.service_zones.find((z) => z.name === region.name)!.id,
      shipping_profile_id: profile.id,
      type: { label: "TEST flat rate", description: "TEST synthetic shipping", code: `test-${region.currency_code}` },
      prices: [{ currency_code: region.currency_code, amount: 5 }, { region_id: region.id, amount: 5 }],
      rules: [{ attribute: "enabled_in_store", value: "true", operator: "eq" }, { attribute: "is_return", value: "false", operator: "eq" }],
    }] })
  }
  const [store] = await stores.listStores()
  await updateStoresWorkflow(container).run({ input: { selector: { id: store.id }, update: {
    name: "TEST MyFY", default_sales_channel_id: shops[0].id, default_location_id: location.id,
    supported_currencies: [{ currency_code: "usd", is_default: true }, { currency_code: "eur", is_default: false }],
  } } })

  for (const [index, handle] of ["test-shop-a-only", "test-shared"].entries()) {
    if ((await products.listProducts({ handle })).length) continue
    await createProductsWorkflow(container).run({ input: { products: [{
      title: index === 0 ? "TEST Shop A Only" : "TEST Shared Product", handle,
      description: "TEST synthetic product", status: ProductStatus.PUBLISHED,
      shipping_profile_id: profile.id, metadata: { seed: "TEST MyFY" },
      options: [{ title: "TEST Size", values: ["TEST Small", "TEST Large"] }],
      variants: ["Small", "Large"].map((size, i) => ({
        title: `TEST ${size}`, sku: `TEST-${index}-${size}`, manage_inventory: true,
        options: { "TEST Size": `TEST ${size}` },
        prices: [{ currency_code: "usd", amount: 20 + i * 5 }, { currency_code: "eur", amount: 18 + i * 5 }],
      })),
      sales_channels: (index === 0 ? [shops[0]] : shops).map(({ id }) => ({ id })),
    }] } })
  }
  const items = await inventory.listInventoryItems({ sku: ["TEST-0-Small", "TEST-0-Large", "TEST-1-Small", "TEST-1-Large"] })
  for (const item of items) {
    if ((await inventory.listInventoryLevels({ inventory_item_id: item.id, location_id: location.id })).length) continue
    await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: [{ inventory_item_id: item.id, location_id: location.id, stocked_quantity: 100 }] } })
  }

  let [user] = await users.listUsers({ email })
  if (!user) user = await users.createUsers({ email, first_name: "TEST", last_name: "Admin" })
  const identities = await auth.listProviderIdentities({ provider: "emailpass", entity_id: email })
  if (!identities.length) {
    const { success, authIdentity, error } = await auth.register("emailpass", { body: { email, password } })
    if (!success || !authIdentity) throw new Error(error || "Admin registration failed")
    await auth.updateAuthIdentities({ id: authIdentity.id, app_metadata: { user_id: user.id } })
  } else {
    const identityId = identities[0].auth_identity_id
    if (!identityId) throw new Error("Admin provider identity has no auth identity")
    const identity = await auth.retrieveAuthIdentity(identityId)
    if (identity.app_metadata?.user_id && identity.app_metadata.user_id !== user.id) throw new Error("Admin identity belongs to another user")
    await auth.updateAuthIdentities({ id: identity.id, app_metadata: { ...identity.app_metadata, user_id: user.id } })
  }
  console.log("TEST MyFY seed complete (existing inventory and admin password preserved)")
}
