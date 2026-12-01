import { validId } from "../site-studio/api"
import { record } from "../site-studio/model"

export const roles = ["viewer", "catalog", "orders"] as const
export type Role = typeof roles[number]
export type Grant = { siteId: string; role: Role }
export type TeamSite = { id: string; name: string }
export type Employee = { id: string; name: string; email: string; version: number; grants: Grant[] }
export type Directory = { sites: TeamSite[]; employees: Employee[] }
export type NewEmployee = { name: string; email: string; password: string }

const root = "/admin/myfy/team"
export class TeamError extends Error {
  constructor(readonly status: number) { super(`Team access: ${status}`) }
}

async function request(path: string, body: NewEmployee | { version: number; grants: Grant[] } | undefined, signal: AbortSignal | undefined, fetcher: typeof fetch) {
  const response = await fetcher(path, {
    method: body ? "POST" : "GET", mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error", signal,
    headers: body ? { Accept: "application/json", "Content-Type": "application/json" } : { Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) throw new TeamError(response.status)
  const raw: unknown = await response.json().catch(() => null)
  if (!record(raw)) throw new TeamError(502)
  return raw
}

function newId(value: unknown, seen: Set<string>): string {
  if (!validId(value) || seen.has(value)) throw new TeamError(502)
  seen.add(value)
  return value
}

export async function loadTeam(signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<Directory> {
  const raw = await request(root, undefined, signal, fetcher)
  if (!Array.isArray(raw.sites) || !Array.isArray(raw.employees)) throw new TeamError(502)
  const siteIds = new Set<string>(), employeeIds = new Set<string>()
  const sites: TeamSite[] = raw.sites.map((item: unknown) => {
    if (!record(item) || typeof item.name !== "string" || !item.name.trim()) throw new TeamError(502)
    return { id: newId(item.id, siteIds), name: item.name }
  })
  const employees: Employee[] = raw.employees.map((item: unknown) => {
    if (!record(item) || typeof item.name !== "string" || !item.name.trim() || typeof item.email !== "string" || !item.email.trim() ||
      typeof item.version !== "number" || !Number.isSafeInteger(item.version) || item.version < 1 || !Array.isArray(item.grants)) throw new TeamError(502)
    const assigned = new Set<string>()
    const grants: Grant[] = item.grants.map((grant: unknown) => {
      if (!record(grant) || typeof grant.siteId !== "string" || !siteIds.has(grant.siteId) || !roles.some(role => role === grant.role)) throw new TeamError(502)
      return { siteId: newId(grant.siteId, assigned), role: grant.role as Role }
    })
    return { id: newId(item.id, employeeIds), name: item.name, email: item.email, version: item.version, grants }
  })
  return { sites, employees }
}

export async function createEmployee({ name, email, password }: NewEmployee, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<string> {
  const raw = await request(root, { name, email, password }, signal, fetcher)
  if (!validId(raw.id)) throw new TeamError(502)
  return raw.id
}

export async function saveGrants(id: string, version: number, grants: Grant[], signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<number> {
  if (!validId(id)) throw new TeamError(400)
  const raw = await request(`${root}/${encodeURIComponent(id)}`, { version, grants }, signal, fetcher)
  if (raw.id !== id || raw.version !== version + 1) throw new TeamError(502)
  return raw.version as number
}
