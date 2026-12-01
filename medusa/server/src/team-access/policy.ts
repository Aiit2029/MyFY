import type { AuthenticatedMedusaRequest, MedusaRequest } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

export class TeamError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

type TeamEnv = Record<string, string | undefined>
const roles = z.enum(["viewer", "catalog", "orders"])
export type Role = z.infer<typeof roles>
export type Operation = "products.read" | "products.create" | "orders.read"
export type Grant = { siteId: string; role: Role }

export function may(role: unknown, operation: unknown): boolean {
  switch (role) {
    case "viewer": return operation === "products.read" || operation === "orders.read"
    case "catalog": return operation === "products.read" || operation === "products.create"
    case "orders": return operation === "orders.read"
    default: return false
  }
}

export function teamOrigin(env: TeamEnv = process.env): URL {
  if (env.TEAM_ACCESS_ENABLED !== "true") throw new TeamError(404, "Not found")
  const raw = env.TEAM_ACCESS_ORIGIN
  if (raw) {
    try {
      const url = new URL(raw)
      const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      if (raw === url.origin && !url.hostname.includes("*") && (url.protocol === "https:" || (url.protocol === "http:" && local))) return url
    } catch {}
  }
  throw new TeamError(503, "Team access is unavailable")
}

export function ensureTeamMutation(req: MedusaRequest, env: TeamEnv = process.env): void {
  const origin = teamOrigin(env)
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) throw new TeamError(405, "Method not allowed")
  if (req.headers.origin !== origin.origin) throw new TeamError(403, "Origin not allowed")
  if (origin.protocol === "http:" && (req.headers.host !== origin.host || !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket?.remoteAddress || ""))) {
    throw new TeamError(403, "Local connection required")
  }
  const type = req.headers["content-type"]
  if (typeof type !== "string" || type.split(";", 1)[0].trim().toLowerCase() !== "application/json") throw new TeamError(415, "JSON required")
}

export function assertOwner(req: AuthenticatedMedusaRequest, env: TeamEnv = process.env): string {
  teamOrigin(env)
  const actor = req.auth_context
  if (!actor?.actor_id) throw new TeamError(401, "Sign in required")
  const owners = (env.TEAM_OWNER_IDS || "").split(",").map(id => id.trim()).filter(Boolean)
  if (actor.actor_type !== "user" || !actor.auth_identity_id || actor.purpose || actor.impersonator_id || req.secret_key_context || !owners.includes(actor.actor_id)) {
    throw new TeamError(403, "Owner access required")
  }
  return actor.actor_id
}

const email = z.string().trim().max(254).email().regex(/^[\x21-\x7e]+$/).toLowerCase()
const password = z.string().min(12).max(128).refine(value => !!value.trim())
const creation = z.strictObject({ email, name: z.string().trim().min(1).max(80).regex(/^[^\x00-\x1f\x7f-\x9f]+$/), password })
const login = z.strictObject({ email, password: z.string().min(1).max(128) })
const grant = z.strictObject({ siteId: z.string().min(1).max(80).regex(/^[a-z0-9][a-z0-9_-]*$/), role: roles })
const replacement = z.strictObject({ version: z.number().int().positive().lt(2147483647), grants: z.array(grant).max(256) })
  .refine(input => new Set(input.grants.map(item => item.siteId)).size === input.grants.length)

export function newStaffInput(input: unknown) {
  const result = creation.safeParse(input)
  if (!result.success) throw new TeamError(400, "Invalid employee details")
  return result.data
}

export function loginInput(input: unknown) {
  const result = login.safeParse(input)
  if (!result.success) throw new TeamError(400, "Invalid sign-in details")
  return result.data
}

export function grantsInput(input: unknown) {
  const result = replacement.safeParse(input)
  if (!result.success) throw new TeamError(400, "Invalid access assignment")
  return result.data
}
