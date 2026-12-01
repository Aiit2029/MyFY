import { randomUUID } from "node:crypto"
import type { MedusaRequest } from "@medusajs/framework/http"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

export const teamDb = (req: MedusaRequest): Knex => req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)

export function activeSites(db: Knex) {
  return db("myfy_team_site as site").join("sales_channel as channel", "channel.id", "site.channel_id")
    .where("channel.is_disabled", false).whereNull("channel.deleted_at")
}

export function activeGrants(db: Knex) {
  return activeSites(db).join("myfy_team_grant as assignment", "assignment.site_id", "site.id")
    .whereIn("assignment.role", ["viewer", "catalog", "orders"])
}

export function audit(db: Knex.Transaction, action: string, actor: string, staff: string, version?: number, site?: string) {
  return db("myfy_team_audit").insert({ id: randomUUID(), action, actor_id: actor, staff_id: staff, version: version ?? null, site_id: site ?? null })
}
