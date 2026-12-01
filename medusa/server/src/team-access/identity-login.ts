import { randomBytes } from "node:crypto"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { readToken, sessionCookie, sessionSeconds, tokenDigest, verifyPassword } from "./identity-crypto"
import { audit, teamDb } from "./identity-db"
import { ensureTeamMutation, loginInput, TeamError } from "./policy"

const bucketTable = "myfy_team_login_bucket"
const windowMs = 15 * 60 * 1000

export async function takeLoginAttempt(db: Knex, address: string, email: string, now = Date.now()) {
  const windowId = Math.floor(now / windowMs)
  const allowed = await db.transaction(async trx => {
    await trx(bucketTable).where("window_id", "<", windowId).delete()
    for (const [key, limit] of [[`addr:${address}`, 40], [`email:${email}`, 8]] as const) {
      const consumed = await trx(bucketTable).insert({ bucket_key: tokenDigest(key), window_id: windowId, attempts: 1 })
        .onConflict(["bucket_key", "window_id"]).merge({ attempts: trx.raw("?? + 1", [`${bucketTable}.attempts`]) })
        .where(`${bucketTable}.attempts`, "<", limit).returning("attempts")
      if (!consumed.length) return false
    }
    return true
  })
  if (!allowed) throw new TeamError(429, "Too many sign-in attempts; try again later")
}

async function revokePresented(trx: Knex.Transaction, token: string | null) {
  if (!token) return
  const [session] = await trx("myfy_team_session").where({ token_hash: tokenDigest(token) }).whereNull("revoked_at")
    .update({ revoked_at: new Date().toISOString() }).returning("staff_id")
  if (session) await audit(trx, "session.revoke", session.staff_id, session.staff_id)
}

export async function signIn(req: MedusaRequest, res: MedusaResponse) {
  ensureTeamMutation(req)
  const { email, password } = loginInput(req.body)
  const db = teamDb(req)
  await takeLoginAttempt(db, req.socket.remoteAddress || "unknown", email)
  const employee = await db("myfy_team_staff").where({ email }).first("id", "password_hash")
  const matches = await verifyPassword(password, employee?.password_hash)
  if (!matches || !employee) throw new TeamError(401, "Invalid email or password")
  const token = randomBytes(32).toString("hex"), cookie = sessionCookie(token)
  await db.transaction(async trx => {
    const current = await trx("myfy_team_staff").where({ id: employee.id }).first("password_hash").forShare()
    if (current?.password_hash !== employee.password_hash) throw new TeamError(401, "Invalid email or password")
    await trx("myfy_team_session").where("expires_at", "<=", new Date().toISOString()).delete()
    await revokePresented(trx, readToken(req.headers.cookie))
    await trx("myfy_team_session").insert({ token_hash: tokenDigest(token), staff_id: employee.id, expires_at: new Date(Date.now() + sessionSeconds * 1000).toISOString() })
    await audit(trx, "session.create", employee.id, employee.id)
  })
  res.setHeader("Set-Cookie", cookie)
  return { ok: true }
}

export async function signOut(req: MedusaRequest, res: MedusaResponse) {
  ensureTeamMutation(req)
  const token = readToken(req.headers.cookie)
  if (token) await teamDb(req).transaction(trx => revokePresented(trx, token))
  res.setHeader("Set-Cookie", sessionCookie(null))
  return { ok: true }
}
