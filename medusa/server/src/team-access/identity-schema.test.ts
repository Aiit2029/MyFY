import assert from "node:assert/strict"
import test from "node:test"
import { memoryDb } from "./identity-db.test-helper"

test("the empty schema has unique existing channels, explicit valid grants and no default access", async context => {
  const db = await memoryDb()
  context.after(() => db.destroy())
  await db("sales_channel").insert({ id: "channel-a" })
  const site = { id: "north", channel_id: "channel-a", name: "North" }
  await db("myfy_team_site").insert(site)
  await assert.rejects(db("myfy_team_site").insert({ ...site, id: "another" }))
  await assert.rejects(db("myfy_team_site").insert({ ...site, id: "another", channel_id: "missing" }))
  const staff = { id: "staff", name: "Employee", email: "employee@example.test", password_hash: "unit hash" }
  await db("myfy_team_staff").insert(staff)
  await assert.rejects(db("myfy_team_staff").insert({ ...staff, id: "other" }))
  assert.deepEqual(await db("myfy_team_grant").select("role"), [])
  const grant = { staff_id: staff.id, site_id: site.id, role: "viewer" }
  await assert.rejects(db("myfy_team_grant").insert({ ...grant, role: "owner" }))
  await assert.rejects(db("myfy_team_grant").insert({ ...grant, site_id: "missing" }))
  await db("myfy_team_grant").insert(grant)
  await assert.rejects(db("myfy_team_grant").insert({ ...grant, role: "orders" }))
})
