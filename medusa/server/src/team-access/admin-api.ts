import { randomUUID } from "node:crypto"
import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { hashPassword } from "./identity-crypto"
import { activeGrants, activeSites, audit, teamDb } from "./identity-db"
import { assertOwner, ensureTeamMutation, grantsInput, newStaffInput, TeamError, type Grant } from "./policy"

export async function roster(req: AuthenticatedMedusaRequest) {
  assertOwner(req)
  return teamDb(req).transaction(async trx => {
    const rows = await trx("myfy_team_staff").select("id", "name", "email", "version").orderBy("id").forShare()
    const sites = await activeSites(trx).select("site.id", "site.name").orderBy("site.id").forShare()
    const assignments = await activeGrants(trx).whereIn("assignment.staff_id", rows.map(row => row.id))
      .select("assignment.staff_id", "assignment.site_id as siteId", "assignment.role").orderBy("assignment.site_id")
    const byEmployee = new Map<string, Grant[]>()
    for (const { staff_id, siteId, role } of assignments) {
      const grants = byEmployee.get(staff_id) ?? []
      grants.push({ siteId, role })
      byEmployee.set(staff_id, grants)
    }
    return { sites, employees: rows.map(row => ({ ...row, grants: byEmployee.get(row.id) ?? [] })) }
  })
}

export async function createEmployee(req: AuthenticatedMedusaRequest) {
  const owner = assertOwner(req)
  ensureTeamMutation(req)
  const { name, email, password } = newStaffInput(req.body)
  const passwordHash = await hashPassword(password), id = randomUUID()
  return teamDb(req).transaction(async trx => {
    const created = await trx("myfy_team_staff").insert({ id, name, email, password_hash: passwordHash }).onConflict("email").ignore().returning("id")
    if (!created.length) throw new TeamError(409, "Employee email already exists")
    await audit(trx, "employee.create", owner, id, 1)
    return { id }
  })
}

export async function replaceAccess(req: AuthenticatedMedusaRequest) {
  const owner = assertOwner(req)
  ensureTeamMutation(req)
  const id = req.params.id
  if (typeof id !== "string" || !id || id.length > 128 || id.includes("\0")) throw new TeamError(404, "Employee not found")
  const { version, grants } = grantsInput(req.body)
  return teamDb(req).transaction(async trx => {
    const employee = await trx("myfy_team_staff").where({ id }).first("version").forUpdate()
    if (!employee) throw new TeamError(404, "Employee not found")
    if (employee.version !== version) throw new TeamError(409, "Access changed; reload before saving")
    if (grants.length) {
      const active = await activeSites(trx).whereIn("site.id", grants.map(grant => grant.siteId)).select("site.id").orderBy("site.id").forShare()
      if (active.length !== grants.length) throw new TeamError(400, "Site is unavailable")
    }
    await trx("myfy_team_grant").where({ staff_id: id }).delete()
    if (grants.length) await trx("myfy_team_grant").insert(grants.map(({ siteId, role }) => ({ staff_id: id, site_id: siteId, role })))
    const next = version + 1
    await trx("myfy_team_staff").where({ id }).update({ version: next })
    await audit(trx, "access.replace", owner, id, next)
    return { id, version: next }
  })
}
