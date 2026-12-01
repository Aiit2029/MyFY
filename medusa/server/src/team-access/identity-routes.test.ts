import assert from "node:assert/strict"
import test, { type TestContext } from "node:test"
import { memoryDb } from "./identity-db.test-helper"
import { teamSession, mySites, withSiteAccess } from "./identity"
import { GET as roster, POST as add } from "../api/admin/myfy/team/route"
import { POST as replace } from "../api/admin/myfy/team/[id]/route"
import { POST as signIn, DELETE as signOut } from "../api/team-api/session/route"
import { readToken, tokenDigest } from "./identity-crypto"
import { takeLoginAttempt } from "./identity-login"

const origin = "http://127.0.0.1:4920"
const actor = { actor_type: "user", actor_id: "owner", auth_identity_id: "owner_identity" }
const staff = { name: "Employee", email: "worker@example.test", password: "test employee passphrase" }

async function fixture(context: TestContext) {
  const env = { TEAM_ACCESS_ENABLED: "true", TEAM_OWNER_IDS: "owner", TEAM_ACCESS_ORIGIN: origin }
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key]
    process.env[key] = value
    context.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous })
  }
  const db = await memoryDb()
  context.after(() => db.destroy())
  for (const id of ["north", "craft", "third", "disabled", "deleted"]) {
    await db("sales_channel").insert({ id: `sc_${id}`, is_disabled: id === "disabled", deleted_at: id === "deleted" ? new Date().toISOString() : null })
    await db("myfy_team_site").insert({ id, name: `Shop ${id}`, channel_id: `sc_${id}` })
  }
  const headers = { origin, host: new URL(origin).host, "content-type": "application/json" }
  function request(method: string, body?: object, extra: object = {}) {
    return { method, headers, body, params: {}, socket: { remoteAddress: "127.0.0.1" }, scope: { resolve(key: string) { assert.equal(key, "__pg_connection__"); return db } }, ...extra } as never
  }
  return { db, request, headers }
}

async function invoke(route: (req: never, res: never) => Promise<unknown>, req: never) {
  const res = {
    statusCode: 200, headers: {} as Record<string, string>, body: undefined as any,
    setHeader(key: string, value: string) { this.headers[key.toLowerCase()] = value },
    status(code: number) { this.statusCode = code; return this },
    json(value: unknown) { this.body = value; return this },
  }
  await route(req, res as never)
  assert.match(res.headers["cache-control"], /no-store/)
  return res
}

test("owner creates only an unprivileged employee and atomically replaces grants with a version precondition", async context => {
  const { db, request } = await fixture(context)
  const owner = { auth_context: actor }
  const ok = await invoke(add, request("POST", staff, owner))
  assert.equal(ok.statusCode, 201)
  const id = ok.body.id
  assert.match(id, /^[a-f0-9-]{36}$/)
  assert.deepEqual(Object.keys(ok.body), ["id"])
  assert.equal((await invoke(add, request("POST", { ...staff, email: staff.email.toUpperCase() }, owner))).statusCode, 409)
  const get = async () => (await invoke(roster, request("GET", undefined, owner))).body
  const first = await get()
  assert.deepEqual(first.sites.map((site: any) => site.id), ["craft", "north", "third"])
  assert.deepEqual(first.employees, [{ id, name: staff.name, email: staff.email, version: 1, grants: [] }])
  const update = (version: number, grants: object[]) => invoke(replace, request("POST", { version, grants }, { ...owner, params: { id } }))
  const north = { siteId: "north", role: "catalog" }, craft = { siteId: "craft", role: "orders" }
  assert.deepEqual((await update(1, [north, craft])).body, { id, version: 2 })
  assert.equal((await update(1, [])).statusCode, 409)
  for (const siteId of ["missing", "disabled", "deleted"]) assert.equal((await update(2, [craft, { ...north, siteId }])).statusCode, 400)
  assert.deepEqual((await get()).employees[0].grants, [craft, north])
  assert.deepEqual((await update(2, [])).body, { id, version: 3 })
  assert.deepEqual((await get()).employees[0].grants, [])
  const audit = await db("myfy_team_audit").select("actor_id", "staff_id", "action", "version").orderBy("version")
  assert.deepEqual(audit.map(row => [row.actor_id, row.staff_id, row.version]), [["owner", id, 1], ["owner", id, 2], ["owner", id, 3]])
  assert.ok(!JSON.stringify(await db("myfy_team_audit")).includes(staff.email))
})

test("a staff cookie follows fresh grants, active channels, revocation and expiry without exposing credentials", async context => {
  const { db, request, headers } = await fixture(context)
  const { id } = (await invoke(add, request("POST", staff, { auth_context: actor }))).body
  const creds = { email: staff.email, password: staff.password }
  const bad = await invoke(signIn, request("POST", { ...creds, password: "wrong" }))
  const absent = await invoke(signIn, request("POST", { ...creds, email: "nobody@example.test" }))
  assert.equal(bad.statusCode, 401)
  assert.equal(absent.statusCode, bad.statusCode)
  assert.deepEqual(absent.body, bad.body)
  assert.ok(!bad.headers["set-cookie"])
  const success = await invoke(signIn, request("POST", creds))
  assert.deepEqual(success.body, { ok: true })
  const cookie = success.headers["set-cookie"].split(";")[0], token = readToken(cookie)!
  const session = await db("myfy_team_session").first()
  assert.equal(session.token_hash, tokenDigest(token))
  assert.ok(!JSON.stringify(session).includes(token))
  assert.ok(new Date(session.expires_at).valueOf() - Date.now() <= 4 * 3600_000)
  const signed = (method = "GET") => request(method, {}, { headers: { ...headers, cookie } })
  const update = (version: number, grants: object[]) => invoke(replace, request("POST", { version, grants }, { auth_context: actor, params: { id } }))
  assert.deepEqual(await teamSession(signed()), { id, name: "Employee" })
  assert.deepEqual(await mySites(signed()), [])
  const grant = { siteId: "north", role: "catalog" }
  assert.equal((await update(1, [grant])).statusCode, 200)
  assert.deepEqual(await mySites(signed()), [{ id: "north", name: "Shop north", role: "catalog" }])
  assert.deepEqual(await withSiteAccess(signed("POST"), "north", "products.create", async (site, trx) => {
    assert.equal(trx.isTransaction, true)
    return site
  }), { id: "north", name: "Shop north", channelId: "sc_north", role: "catalog" })
  const noRead = async () => { throw Error("restricted callback ran") }
  await assert.rejects(withSiteAccess(signed(), "north", "orders.read", noRead), { status: 403 })
  await assert.rejects(withSiteAccess(signed(), "third", "products.read", noRead), { status: 404 })
  await db("sales_channel").where({ id: "sc_north" }).update({ is_disabled: true })
  assert.deepEqual(await mySites(signed()), [])
  await assert.rejects(withSiteAccess(signed("POST"), "north", "products.create", noRead), { status: 404 })
  await db("sales_channel").where({ id: "sc_north" }).update({ is_disabled: false })
  assert.equal((await update(2, [])).statusCode, 200)
  await assert.rejects(withSiteAccess(signed("POST"), "north", "products.create", noRead), { status: 404 })
  const loggedOut = await invoke(signOut, signed("DELETE"))
  assert.deepEqual(loggedOut.body, { ok: true })
  assert.match(loggedOut.headers["set-cookie"], /Max-Age=0/)
  await assert.rejects(teamSession(signed()), { status: 401 })
  await db("myfy_team_session").where({ token_hash: session.token_hash }).update({ revoked_at: null, expires_at: "2000-01-01T00:00:00.000Z" })
  await assert.rejects(teamSession(signed()), { status: 401 })
})

test("features closed, wrong credentials domains, body type and missing origins cannot reach writes or leak internals", async context => {
  const { db, request, headers } = await fixture(context)
  assert.equal((await invoke(roster, request("GET"))).statusCode, 401)
  for (const actor_type of ["app", "api-key", "customer"]) assert.equal((await invoke(add, request("POST", staff, { auth_context: { ...actor, actor_type } }))).statusCode, 403)
  assert.equal((await invoke(add, request("POST", staff, { auth_context: { ...actor, actor_id: "another-user" } }))).statusCode, 403)
  assert.equal((await invoke(add, request("POST", { ...staff, role: "owner" }, { auth_context: actor }))).statusCode, 400)
  for (const [route, method] of [[signIn, "POST"], [signOut, "DELETE"], [add, "POST"], [replace, "POST"]] as const) {
    assert.equal((await invoke(route, request(method, {}, { auth_context: actor, headers: { ...headers, origin: undefined } }))).statusCode, 403)
    assert.equal((await invoke(route, request(method, {}, { auth_context: actor, headers: { ...headers, "content-type": "text/plain" } }))).statusCode, 415)
  }
  assert.deepEqual(await db("myfy_team_staff"), [])
  const dbFailure = { resolve() { throw Error("synthetic-internal-detail") } }
  const unavailable = await invoke(roster, request("GET", undefined, { auth_context: actor, scope: dbFailure }))
  assert.equal(unavailable.statusCode, 503)
  assert.ok(!JSON.stringify(unavailable.body).includes("synthetic-internal-detail"))
  delete process.env.TEAM_ACCESS_ENABLED
  assert.equal((await invoke(add, request("POST", staff, { auth_context: actor }))).statusCode, 404)
  assert.equal((await invoke(signIn, request("POST", { email: staff.email, password: staff.password }))).statusCode, 404)
})

test("login budgets survive new requests and cap both rotating accounts and repeated email across addresses", async context => {
  const { db } = await fixture(context)
  const start = 900_000 * 1000
  for (let index = 0; index < 8; index++) await takeLoginAttempt(db, `addr-${index}`, staff.email, start)
  await assert.rejects(takeLoginAttempt(db, "another-addr", staff.email, start), { status: 429 })
  for (let index = 0; index < 40; index++) await takeLoginAttempt(db, "addr-common", `person${index}@example.test`, start)
  await assert.rejects(takeLoginAttempt(db, "addr-common", "fresh@example.test", start), { status: 429 })
  assert.ok(!JSON.stringify(await db("myfy_team_login_bucket")).includes(staff.email))
  assert.ok(!JSON.stringify(await db("myfy_team_login_bucket")).includes("addr-common"))
  await takeLoginAttempt(db, "addr-common", staff.email, start + 900_000)
})
