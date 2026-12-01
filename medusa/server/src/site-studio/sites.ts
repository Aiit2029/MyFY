import { StudioError } from "./errors"

export type Site = "north" | "craft"
export type SiteDescriptor = {
  id: Site
  name: string
  channelId: string | null
  storefrontUrl: string | null
}
type ChannelLookup = (ids: string[]) => Promise<{ id: string; is_disabled: boolean }[]>

export function requireSite(id: unknown): Site {
  if (id !== "north" && id !== "craft") throw new StudioError(404, "Site not found")
  return id
}

function storefrontOrigin(value: string | undefined): string | null {
  if (!value || /[\s*\\]/.test(value)) return null
  try {
    const url = new URL(value)
    if (value !== url.origin && value !== `${url.origin}/`) return null
    const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    return url.protocol === "https:" || (url.protocol === "http:" && isLoopback) ? url.origin : null
  } catch { return null }
}

export async function configuredSites(env: Record<string, string | undefined>, lookup: ChannelLookup): Promise<SiteDescriptor[]> {
  const ids = [env.STUDIO_NORTH_CHANNEL_ID, env.STUDIO_CRAFT_CHANNEL_ID]
  const origins = [storefrontOrigin(env.STUDIO_NORTH_URL), storefrontOrigin(env.STUDIO_CRAFT_URL)]
  const sites: SiteDescriptor[] = [
    { id: "north", name: "Forlz North", channelId: null, storefrontUrl: origins[0] !== origins[1] ? origins[0] : null },
    { id: "craft", name: "Forlz Craft", channelId: null, storefrontUrl: origins[0] !== origins[1] ? origins[1] : null },
  ]
  if (ids[0] === ids[1] || !ids.every((id): id is string => !!id && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id))) return sites
  const channels = await lookup(ids)
  if (channels.length === 2 && ids.every(id => channels.some(channel => channel.id === id && channel.is_disabled === false))) {
    sites.forEach((site, index) => { site.channelId = ids[index] })
  }
  return sites
}

export function requireChannel(sites: SiteDescriptor[], site: Site): string {
  const id = sites.find(descriptor => descriptor.id === site)?.channelId
  if (!id) throw new StudioError(503, "Both sites must have distinct active sales channels configured")
  return id
}

export function requireStoreChannel(ids: unknown, channel: string) {
  if (!Array.isArray(ids) || ids.length !== 1 || ids[0] !== channel) throw new StudioError(404, "Site not found")
}
