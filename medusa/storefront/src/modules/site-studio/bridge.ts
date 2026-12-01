import { hasKeys, isDesign, isLocale, type Design, type Locale, type Site } from "./design.ts"

export function trustedOrigin(value?: string | null): string | null {
  if (!value || /[\s*\\]/.test(value)) return null
  try {
    const url = new URL(value)
    if (value !== url.origin && value !== `${url.origin}/`) return null
    if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i.test(url.hostname) && !/^\[[0-9a-f:]+\]$/i.test(url.hostname)) return null
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    return url.protocol === "https:" || (local && url.protocol === "http:") ? url.origin : null
  } catch { return null }
}

export function hasStudioReferrer(value: string | null, origin: string | null): boolean {
  if (!value || !origin) return false
  try {
    const ref = new URL(value)
    return (ref.protocol === "https:" || ref.protocol === "http:") && !ref.username && !ref.password && ref.origin === origin
  } catch { return false }
}

export type PreviewState = { kind: "waiting" | "forbidden" | "invalid" } | { kind: "design"; design: Design; locale: Locale }

export function connectPreview(win: Window, referrer: string, configured: string | null, site: Site, mediaBase: string | null, show: (state: PreviewState) => void) {
  const origin = trustedOrigin(configured)
  const parent = win.parent
  if (!origin || !parent || parent === win || !hasStudioReferrer(referrer, origin)) {
    show({ kind: "forbidden" })
    return () => {}
  }
  const receive = (event: MessageEvent<unknown>) => {
    if (event.source !== parent || event.origin !== origin) return
    const data = event.data
    if (!data || typeof data !== "object" || !("type" in data) || data.type !== "myfy.studio.design" || !("site" in data) || data.site !== site) return
    if (!hasKeys(data, ["type", "site", "locale", "design"]) || !isLocale(data.locale) || !isDesign(data.design, site, mediaBase)) {
      show({ kind: "invalid" })
      return
    }
    show({ kind: "design", design: data.design, locale: data.locale })
  }
  win.addEventListener("message", receive)
  parent.postMessage({ type: "myfy.studio.ready", site }, origin)
  return () => win.removeEventListener("message", receive)
}
