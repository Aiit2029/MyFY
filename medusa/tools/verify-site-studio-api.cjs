const fs = require("node:fs")
const http = require("node:http")
const path = require("node:path")
const { randomUUID } = require("node:crypto")
const { isDeepStrictEqual: same } = require("node:util")

const lab = "E:\\MyFY-Studio-Lab"
const origin = "http://127.0.0.1:4910"
const evidence = path.resolve(__dirname, "../docs/verification/site-studio/api.json")
const adminPath = "/admin/myfy/site-studio"
const publicPath = "/store/myfy/site-design"
const sites = ["north", "craft"]
const markets = { us: "usd", cn: "cny", de: "eur" }
const samples = {
  north: { handle: "studio-north-meridian-pendant", titles: { en: "Meridian Dining Pendant", zh: "子午线黄铜餐吊灯", de: "Meridian Pendelleuchte" }, prices: { usd: 189, cny: 1380, eur: 175 } },
  craft: { handle: "studio-craft-kiln-table-lamp", titles: { en: "Kiln Stoneware Table Lamp", zh: "窑石亚麻陶瓷台灯", de: "Kiln Tischleuchte aus Steinzeug" }, prices: { usd: 118, cny: 860, eur: 109 } },
}

class CheckFailed extends Error {}
function check(condition, label) { if (!condition) throw new CheckFailed(label) }

function lockedUrl(route, query = {}) {
  check(typeof route === "string" && /^\/(?!\/)/.test(route) && !/[\\\s?#%]/.test(route), "Non-local or invalid test path")
  const url = new URL(route, origin)
  check(url.origin === origin && url.pathname === route, "Non-local or invalid test path")
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
  return url
}

function request(route, { method = "GET", query, headers = {}, body } = {}) {
  const url = lockedUrl(route, query)
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body))
  return new Promise((resolve, reject) => {
    const outgoing = http.request(url, {
      method, agent: false,
      headers: { Accept: "application/json", ...(payload ? { "Content-Type": "application/json", "Content-Length": payload.length } : {}), ...headers },
      signal: AbortSignal.timeout(12000),
    }, incoming => {
      const chunks = []
      let size = 0
      incoming.on("data", chunk => {
        size += chunk.length
        if (size > 1024 * 1024) { outgoing.destroy(); reject(new CheckFailed("Local API response exceeded its limit")); return }
        chunks.push(chunk)
      })
      incoming.on("error", () => reject(new CheckFailed("Local API response interrupted")))
      incoming.on("end", () => {
        let data = null
        try { data = JSON.parse(Buffer.concat(chunks).toString("utf8")) } catch { /* Some rejection responses have no JSON. */ }
        resolve({ status: incoming.statusCode, data, noStore: /\bno-store\b/i.test(String(incoming.headers["cache-control"] ?? "")) })
      })
    })
    outgoing.on("error", () => reject(new CheckFailed("Local API request failed")))
    outgoing.end(payload)
  })
}

async function ok(route, options) {
  const response = await request(route, options)
  check(response.status === 200 && !!response.data, `Local ${route} returned HTTP ${response.status} or non-JSON`)
  return response.data
}

function candidate(label) {
  return {
    copy: {
      en: { title: `Studio QA ${label}`, description: "A local-only North preview.", cta: "Shop", collectionTitle: "Selected designs" },
      zh: { title: "本地排版验证", description: "仅用于本机验收。", cta: "选购", collectionTitle: "精选设计" },
      de: { title: "Lokaler Entwurf", description: "Nur für den lokalen Test.", cta: "Entdecken", collectionTitle: "Auswahl" },
    },
    heroImage: "", heroHref: "/store", accent: "#806041", sections: ["hero", "categories", "collection", "guide"], navigation: [],
  }
}

async function run(report) {
  const shops = JSON.parse(fs.readFileSync(path.join(lab, "shops.json"), "utf8"))
  for (const site of sites) check(/^sc_[A-Za-z0-9_-]+$/.test(shops[site]?.channel) && /^pk_[A-Za-z0-9_-]+$/.test(shops[site]?.key), "Missing local fixture mapping")
  check(shops.north.channel !== shops.craft.channel && shops.north.key !== shops.craft.key, "Fixture keys/channels are not isolated")

  const adminDenial = await request(adminPath), storeDenial = await request(`${publicPath}/north`)
  check([401, 403].includes(adminDenial.status) && [400, 401, 403].includes(storeDenial.status), "Missing credentials were not denied")
  report.auth = { noAdminCredential: adminDenial.status, noPublishableKey: storeDenial.status }
  const credentials = { email: "owner@studio.test", password: fs.readFileSync(path.join(lab, "admin.password"), "utf8").trim() }
  const { token } = await ok("/auth/user/emailpass", { method: "POST", body: credentials })
  check(typeof token === "string" && token.length > 0, "Local owner login returned no session token")
  const admin = { Authorization: `Bearer ${token}` }
  const store = site => ({ "x-publishable-api-key": shops[site].key })
  const catalog = await ok(adminPath, { headers: admin })
  check(catalog.sites?.length === 2 && sites.every((site, index) => catalog.sites.some(entry => entry.id === site && entry.channelId === shops[site].channel && entry.storefrontUrl === `http://localhost:${4911 + index}`)), "Local lab fingerprint mismatch")
  const readAdmin = site => ok(`${adminPath}/${site}`, { headers: admin })
  const publicRead = async site => {
    const result = await request(`${publicPath}/${site}`, { headers: store(site) })
    check(result.status === 200 && result.noStore && same(Object.keys(result.data ?? {}), ["design"]), "Public response is not published-only/no-store")
    return result.data.design
  }
  const change = body => request(`${adminPath}/north`, { headers: admin, method: "POST", body })
  const regions = (await ok("/store/regions", { headers: store("north"), query: { fields: "id,currency_code,countries.iso_2", limit: 50 } })).regions
  const regionIds = {}
  for (const [country, currency] of Object.entries(markets)) {
    const matched = regions.filter(region => region.countries?.some(item => item.iso_2 === country))
    check(matched.length === 1 && matched[0].currency_code === currency, `Missing ${country}/${currency} lab market`)
    regionIds[country] = matched[0].id
  }
  const languages = (await ok("/store/locales", { headers: store("north") })).locales.map(locale => locale.code)
  check(["en", "zh", "de"].every(language => languages.includes(language)), "Missing supported locales")
  report.locales = ["en", "zh", "de"]
  report.scopes = {}; report.localizedPrices = []
  const orderIds = {}
  for (const site of sites) {
    const other = sites.find(value => value !== site)
    const filter = { "sales_channel_id[]": shops[site].channel, limit: 100 }
    const productList = await ok("/admin/products", { headers: admin, query: { ...filter, fields: "handle,sales_channels.id" } })
    const products = productList.products
    check(products.length === productList.count && products.every(product => product.sales_channels?.some(channel => channel.id === shops[site].channel)) &&
      products.some(product => product.handle === samples[site].handle) && !products.some(product => product.handle === samples[other].handle), `Native ${site} product filtering failed`)
    const orderList = await ok("/admin/orders", { headers: admin, query: { ...filter, fields: "id,sales_channel_id" } })
    check(orderList.orders?.length === 1 && orderList.count === 1 && orderList.orders[0].sales_channel_id === shops[site].channel && typeof orderList.orders[0].id === "string", `Native ${site} order filtering failed`)
    orderIds[site] = orderList.orders[0].id
    const denied = await request(`${publicPath}/${other}`, { headers: store(site) })
    check(denied.status === 404 && !Object.hasOwn(denied.data ?? {}, "design") && !Object.hasOwn(denied.data ?? {}, "draft"), "Opposite publishable key was not denied")
    const hidden = await ok("/store/products", { headers: store(site), query: { handle: samples[other].handle, fields: "handle", limit: 2 } })
    check(hidden.products?.length === 0, "Store catalog returned opposite exclusive sample")
    report.scopes[site] = { productCount: products.length, orderCount: orderList.orders.length, exclusiveProductIsolated: true, crossDesignKeyStatus: denied.status }
    for (const [country, currency] of Object.entries(markets)) {
      for (const language of report.locales) {
        const data = await ok("/store/products", { headers: { ...store(site), "x-medusa-locale": language }, query: {
          handle: samples[site].handle, region_id: regionIds[country], country_code: country, limit: 2,
          fields: "handle,title,variants.id,*variants.calculated_price",
        } })
        const product = data.products?.[0], price = product?.variants?.[0]?.calculated_price
        check(data.products?.length === 1 && product.handle === samples[site].handle && product.title === samples[site].titles[language], `Native title mismatch: ${site}/${country}/${language}`)
        check(price?.currency_code === currency && Number(price.calculated_amount) === samples[site].prices[currency], `Native price mismatch: ${site}/${country}/${language}`)
        report.localizedPrices.push({ site, country, locale: language, currency, amount: Number(price.calculated_amount), matchingTranslatedTitle: true })
      }
    }
  }
  check(orderIds.north !== orderIds.craft, "Opposite sites returned the same sample order")

  const [northBefore, craftBefore, northLive, craftLive] = await Promise.all([readAdmin("north"), readAdmin("craft"), publicRead("north"), publicRead("craft")])
  check(same(northBefore.published, northLive) && same(craftBefore.published, craftLive), "Initial published state is inconsistent")
  const suffix = randomUUID().slice(0, 8), designs = [candidate(`A-${suffix}`), candidate(`B-${suffix}`)]
  report.studio = { editedSite: "north", peerSite: "craft", restoredPublished: false, unchangedPeer: false }
  try {
    const attempts = await Promise.all(designs.map(design => change({ action: "save", revision: northBefore.revision, design })))
    const statuses = attempts.map(attempt => attempt.status).sort((left, right) => left - right)
    check(same(statuses, [200, 409]), "Same-revision concurrent saves did not have exactly one winner")
    report.studio.concurrentStatuses = statuses
    const winner = attempts.findIndex(attempt => attempt.status === 200), saved = attempts[winner].data
    check(saved.revision === northBefore.revision + 1 && same(saved.draft, designs[winner]) && same((await readAdmin("north")).draft, designs[winner]) && same(await publicRead("north"), northLive), "Unpublished draft leaked or winning save was not persisted")
    report.studio.privateDraft = true
    const live = await change({ action: "publish", revision: saved.revision })
    check(live.status === 200 && live.data.revision === northBefore.revision + 2 && same(await publicRead("north"), designs[winner]) && same(await publicRead("craft"), craftLive), "Published design not confined to North")
    report.studio.published = true
  } finally {
    let state = await readAdmin("north")
    if (!same(state.published, northLive)) {
      check(state.revision === northBefore.revision + 2 && designs.some(design => same(design, state.published)), "Unexpected external publication; unsafe to restore automatically")
      const rolled = await change({ action: "rollback", revision: state.revision })
      check(rolled.status === 200 && rolled.data.revision === northBefore.revision + 3 && same(rolled.data.published, northLive), "Could not restore initial public design")
      state = rolled.data; report.studio.rollback = true
    }
    if (northBefore.draft && !same(state.draft, northBefore.draft) && designs.some(design => same(design, state.draft))) {
      const restored = await change({ action: "save", revision: state.revision, design: northBefore.draft })
      check(restored.status === 200 && same(restored.data.draft, northBefore.draft), "Could not restore original non-empty draft")
    }
    report.studio.restoredPublished = same(await publicRead("north"), northLive)
    report.studio.unchangedPeer = same(await publicRead("craft"), craftLive) && same(await readAdmin("craft"), craftBefore)
    report.studio.draftAfterRun = northBefore.draft ? "original-nonempty-draft-restored" : "unpublished-test-draft-retained"
    check(report.studio.restoredPublished && report.studio.unchangedPeer, "Final site isolation/restoration check failed")
  }
  check(report.studio.rollback, "Rollback was not exercised")
}

async function main() {
  const report = { target: "loopback studio lab only", checkedAt: new Date().toISOString(), passed: false }
  try { await run(report); report.passed = true }
  catch (error) { report.failure = error instanceof CheckFailed ? error.message : "Local fixture, filesystem or response shape unavailable"; process.exitCode = 1 }
  fs.mkdirSync(path.dirname(evidence), { recursive: true })
  fs.writeFileSync(evidence, JSON.stringify(report, null, 2) + "\n")
  console.log(report.passed ? "Studio API checks passed; redacted evidence saved." : `Studio API checks failed: ${report.failure}`)
}

module.exports = { lockedUrl }
if (require.main === module) main().catch(() => { console.error("Could not complete the local verification or save report."); process.exitCode = 1 })
