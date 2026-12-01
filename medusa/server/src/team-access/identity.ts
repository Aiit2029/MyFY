import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { activeGrants, audit, teamDb } from "./identity-db"
import { readToken, tokenDigest } from "./identity-crypto"
import { ensureTeamMutation, may, TeamError, teamOrigin, type Operation, type Role } from "./policy"

export { ensureTeamMutation, TeamError, type Operation, type Role } from "./policy"

type Employee = { id: string; name: string }
type Session = Employee & { expiresAt: Date | string }
type MySite = { id: string; name: string; role: Role }
type ScopedSite = MySite & { channelId: string }

function requireFresh(session: Session | undefined): asserts session is Session {
  if (!session || !(new Date(session.expiresAt).getTime() > Date.now())) throw new TeamError(401, "Sign in required")
}

async function withSession<T>(req: MedusaRequest, run: (session: Session, trx: Knex.Transaction) => Promise<T>): Promise<T> {
  teamOrigin()
  const token = readToken(req.headers.cookie)
  if (!token) throw new TeamError(401, "Sign in required")
  return teamDb(req).transaction(async trx => {
    const session: Session | undefined = await trx("myfy_team_session as session").join("myfy_team_staff as staff", "staff.id", "session.staff_id")
      .where("session.token_hash", tokenDigest(token)).whereNull("session.revoked_at").where("session.expires_at", ">", new Date().toISOString())
      .first("staff.id", "staff.name", "session.expires_at as expiresAt").forShare()
    requireFresh(session)
    return run(session, trx)
  })
}

export function teamSession(req: MedusaRequest): Promise<Employee> {
  return withSession(req, async ({ id, name }) => ({ id, name }))
}

export function mySites(req: MedusaRequest): Promise<MySite[]> {
  return withSession(req, async (session, trx) => {
    const sites = await activeGrants(trx).where("assignment.staff_id", session.id)
      .select("site.id", "site.name", "assignment.role").orderBy("site.id").forShare()
    requireFresh(session)
    return sites
  })
}

export async function withSiteAccess<T>(req: MedusaRequest, siteId: string, operation: Operation, callback: (site: ScopedSite, trx: Knex.Transaction) => Promise<T>): Promise<T> {
  if (operation === "products.create") ensureTeamMutation(req)
  return withSession(req, async (session, trx) => {
    if (typeof siteId !== "string" || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(siteId)) throw new TeamError(404, "Site not found")
    const site: ScopedSite | undefined = await activeGrants(trx).where("assignment.staff_id", session.id).where("site.id", siteId)
      .first("site.id", "site.name", "site.channel_id as channelId", "assignment.role").forShare()
    requireFresh(session)
    if (!site) throw new TeamError(404, "Site not found")
    if (!may(site.role, operation)) throw new TeamError(403, "Operation not permitted")
    if (operation === "products.create") await audit(trx, "draft.create", session.id, session.id, undefined, site.id)
    return callback(site, trx)
  })
}

export async function teamResponse(req: MedusaRequest, res: MedusaResponse, run: () => Promise<unknown>, status = 200): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  try {
    teamOrigin()
    if (req.method !== "GET" && req.method !== "HEAD") ensureTeamMutation(req)
    const data = await run()
    res.status(status).json(data)
  } catch (error) {
    const safe = error instanceof TeamError ? error : new TeamError(503, "Team access is unavailable")
    res.status(safe.status).json({ message: safe.message })
  }
}
