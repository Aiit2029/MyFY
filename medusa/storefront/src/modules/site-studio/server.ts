import "server-only"
import { hasKeys, isDesign, publicMediaBase, type Design, type Locale, type Site } from "./design"
import { publicCatalog } from "./catalog"

export function studioMediaBase() {
  return publicMediaBase(process.env.R2_PUBLIC_URL || process.env.NEXT_PUBLIC_STUDIO_MEDIA_BASE_URL)
}

async function storeRead(path: string): Promise<unknown> {
  const backend = process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL
  const key = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
  if (!key || !backend) return null
  try {
    const response = await fetch(new URL(path, backend), {
      method: "GET", headers: { "x-publishable-api-key": key, accept: "application/json" },
      cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(4500),
    })
    return response.ok ? await response.json() : null
  } catch { return null }
}

export async function getPublishedDesign(site: Site): Promise<Design | null> {
  const payload = await storeRead(`/store/myfy/site-design/${site}`)
  return hasKeys(payload, ["design"]) && isDesign(payload.design, site, studioMediaBase()) ? payload.design : null
}

function catalogImagePolicy(site: Site) {
  const media = studioMediaBase()
  const publicApi = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL
  const r2 = process.env.NEXT_PUBLIC_R2_HOSTNAME
  const s3 = process.env.MEDUSA_CLOUD_S3_HOSTNAME
  const local = `/themes/forlz-${site}/`
  return (value: unknown): value is string => {
    if (typeof value !== "string" || value.length > 2048 || /[\\\x00-\x20\x7f#]/.test(value)) return false
    if (value.startsWith(local)) return /^(?:[\w-]+\/)*[\w.-]+\.(?:jpe?g|png|webp|avif)$/i.test(value.slice(local.length))
    try {
      const url = new URL(value)
      if (url.username || url.password || !/\.(?:jpe?g|png|webp|avif)$/i.test(url.pathname)) return false
      const backendImage = publicApi && url.origin === new URL(publicApi).origin && url.pathname.startsWith("/static/")
      if (backendImage && (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) return true
      if (url.protocol !== "https:") return false
      if (media && `${url.origin}${url.pathname}`.startsWith(`${media}/`)) return true
      if (url.port) return false
      if (url.hostname === "cdn.shopify.com") return url.pathname.startsWith("/s/files/")
      return (!!r2 && !media && url.hostname === r2) || (!!s3 && url.hostname === s3)
    } catch { return false }
  }
}

export async function getStudioCatalog(site: Site, region: { id: string; currency_code: string }, countryCode: string, locale: Locale) {
  const currency = region.currency_code?.toUpperCase() || ""
  const accept = catalogImagePolicy(site)
  if (!region.id || !/^[A-Z]{3}$/.test(currency) || !/^[a-z]{2}$/.test(countryCode)) return publicCatalog(null, currency, accept)
  const query = new URLSearchParams({ region_id: region.id, country_code: countryCode, locale, limit: "8", order: "-created_at",
    fields: "id,title,handle,thumbnail,images.url,categories.name,categories.handle,*variants.calculated_price" })
  return publicCatalog(await storeRead(`/store/products?${query}`), currency, accept)
}
