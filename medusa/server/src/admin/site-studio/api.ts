import { designIssue, equalDesign, record, safeOrigin, sites } from "./model"
import type { Command, Design, Site, SiteDescriptor } from "./model"

export const apiRoot = "/admin/myfy/site-studio"
export const validId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value)
export type Snapshot = { revision: number; draft: Design | null; published: Design | null; canRollback: boolean }

export class ResponseError extends Error {
  constructor(readonly status: number, readonly field?: string) { super(`Studio request: ${status}`) }
}

async function sessionRequest(path: string, signal: AbortSignal | undefined, command: Command | { title: string } | undefined, fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(path, {
    method: command ? "POST" : "GET", credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store", signal,
    headers: command ? { Accept: "application/json", "Content-Type": "application/json" } : { Accept: "application/json" },
    body: command ? JSON.stringify(command) : undefined,
  })
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const field = record(payload) && typeof payload.message === "string" ? /^Invalid site studio field: (design(?:\.[\w.]+)?)$/.exec(payload.message)?.[1] : undefined
    throw new ResponseError(response.status, field)
  }
  if (!record(payload)) throw new ResponseError(502)
  return payload
}

export async function adminRequest(path: string, signal?: AbortSignal, command?: Command, fetcher: typeof fetch = fetch): Promise<unknown> {
  if (!/^\/admin\/(?:myfy\/site-studio(?:\/(?:north|craft))?|(?:products|orders)\?[^#\\]*)$/.test(path)) throw new ResponseError(0)
  return sessionRequest(path, signal, command, fetcher)
}

export const productTitleLimit = 120

export function productTitle(input: string): string | null {
  const title = input.trim()
  return title && title.length <= productTitleLimit && !/[<>\x00-\x1f\x7f-\x9f]/.test(input) ? title : null
}

export async function createSiteProduct(site: Site, input: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<string> {
  const title = productTitle(input)
  if (!sites.includes(site) || !title) throw new ResponseError(400)
  const value = await sessionRequest(`${apiRoot}/${site}/products`, signal, { title }, fetcher)
  if (!record(value) || !validId(value.id) || !/^prod_[\w-]+$/.test(value.id)) throw new ResponseError(502)
  return value.id
}

export function readRegistry(value: unknown): SiteDescriptor[] {
  if (!record(value) || !Array.isArray(value.sites) || value.sites.length !== 2) throw new ResponseError(502)
  const rawSites: unknown[] = value.sites
  const result = sites.map(id => {
    const item = rawSites.find(row => record(row) && row.id === id)
    if (!record(item) || typeof item.name !== "string" || !item.name.trim()) throw new ResponseError(502)
    return { id, name: item.name, channelId: validId(item.channelId) ? item.channelId : null, storefrontUrl: safeOrigin(item.storefrontUrl) }
  })
  if (!result.every(site => site.channelId) || result[0].channelId === result[1].channelId) result.forEach(site => { site.channelId = null })
  if (result[0].storefrontUrl === result[1].storefrontUrl) result.forEach(site => { site.storefrontUrl = null })
  return result
}

export function readSnapshot(value: unknown, site: Site): Snapshot {
  if (!record(value) || typeof value.revision !== "number" || !Number.isSafeInteger(value.revision) || value.revision < 0 || typeof value.canRollback !== "boolean") throw new ResponseError(502)
  const design = (input: unknown) => {
    if (input !== null && designIssue(input, site)) throw new ResponseError(502)
    return input as Design | null
  }
  return { revision: value.revision, draft: design(value.draft), published: design(value.published), canRollback: value.canRollback }
}

export function verifyWrite(previous: Snapshot, next: Snapshot, command: Command): void {
  if (next.revision !== command.revision + 1 || previous.revision !== command.revision ||
    (command.action === "save" && (!equalDesign(next.draft, command.design) || !equalDesign(next.published, previous.published))) ||
    (command.action === "publish" && (!previous.draft || !equalDesign(next.published, previous.draft))) ||
    (command.action === "rollback" && (!previous.canRollback || equalDesign(next.published, previous.published)))) throw new ResponseError(502)
}
