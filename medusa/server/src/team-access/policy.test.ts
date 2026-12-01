import assert from "node:assert/strict"
import test from "node:test"
import { assertOwner, ensureTeamMutation, grantsInput, may, newStaffInput, teamOrigin } from "./policy"
import { hashPassword, readToken, sessionCookie, tokenDigest, verifyPassword } from "./identity-crypto"

const origin = "http://127.0.0.1:4920"
const env = { TEAM_ACCESS_ENABLED: "true", TEAM_ACCESS_ORIGIN: origin, TEAM_OWNER_IDS: "owner-a, owner-b" }
const actor = { actor_type: "user", actor_id: "owner-b", auth_identity_id: "human-login" }
const json = { origin, "content-type": "application/json; charset=utf-8" }
const request = (headers: object, method = "POST", remoteAddress = "127.0.0.1") => ({ headers: { host: "127.0.0.1:4920", ...headers }, method, socket: { remoteAddress } }) as never
const staff = { email: " Staff+1@Example.Test ", name: " 员工 ", password: "  employee passphrase  " }

test("only registered, explicitly listed human owners manage staff", () => {
  assert.equal(assertOwner({ auth_context: actor } as never, env), "owner-b")
  for (const input of [
    {}, { body: { auth_context: actor } }, { auth_context: { ...actor, actor_id: "owner" } },
    ...["api-key", "customer", "app", ""].map(actor_type => ({ auth_context: { ...actor, actor_type } })),
    { auth_context: { ...actor, auth_identity_id: "" } }, { auth_context: { ...actor, purpose: "reset" } },
    { auth_context: { ...actor, impersonator_id: "operator" } }, { auth_context: actor, secret_key_context: { created_by: "owner-b" } },
  ]) assert.throws(() => assertOwner(input as never, env), (error: any) => [401, 403].includes(error.status))
  assert.throws(() => assertOwner({ auth_context: actor } as never, { ...env, TEAM_OWNER_IDS: "" }), { status: 403 })
  for (const value of [undefined, "1", "TRUE", "false"]) {
    assert.throws(() => assertOwner({ auth_context: actor } as never, { ...env, TEAM_ACCESS_ENABLED: value }), { status: 404 })
  }
})

test("every mutation requires a single canonical configured Origin and JSON, with no request-derived fallback", () => {
  for (const method of ["POST", "PATCH", "PUT", "DELETE"]) assert.doesNotThrow(() => ensureTeamMutation(request(json, method), env))
  for (const actual of [undefined, "null", `${origin}/`, `${origin}.other`, "http://localhost:4920", [origin], `${origin},${origin}`]) {
    assert.throws(() => ensureTeamMutation(request({ ...json, origin: actual, host: "127.0.0.1:4920" }), env), { status: 403 })
  }
  for (const mediaType of [undefined, "application/jsonp", "text/plain", "application/x-www-form-urlencoded", "application/json, text/plain"]) {
    assert.throws(() => ensureTeamMutation(request({ ...json, "content-type": mediaType }), env), { status: 415 })
  }
  assert.throws(() => ensureTeamMutation(request(json, "GET"), env), { status: 405 })
  for (const configured of [undefined, "*", `${origin}/admin`, `http://user@127.0.0.1:4920`, "http://staff.example.test", "null"]) {
    assert.throws(() => teamOrigin({ ...env, TEAM_ACCESS_ORIGIN: configured }), { status: 503 })
  }
})

test("role matrix is exact and denies unknown roles and operations", () => {
  const operations = ["products.read", "products.create", "orders.read", "orders.write", "toString"]
  for (const [role, expected] of Object.entries({viewer: [true, false, true, false, false], catalog: [true, true, false, false, false], orders: [false, false, true, false, false], admin: Array(5).fill(false), constructor: Array(5).fill(false)})) {
    assert.deepEqual(operations.map(operation => may(role, operation)), expected)
  }
})

test("the HTTP cookie exception only applies to a directly connected loopback request for the configured host", () => {
  for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) assert.doesNotThrow(() => ensureTeamMutation(request(json, "POST", address), env))
  assert.throws(() => ensureTeamMutation(request({ ...json, "x-forwarded-for": "127.0.0.1" }, "POST", "192.0.2.2"), env), { status: 403 })
  assert.throws(() => ensureTeamMutation(request({ ...json, host: "staff.example.test", "x-forwarded-host": "127.0.0.1:4920" }), env), { status: 403 })
  assert.throws(() => ensureTeamMutation(request({ ...json, host: undefined }), env), { status: 403 })
})

test("creation normalizes name and email, preserves the password and cannot smuggle grants", () => {
  assert.deepEqual(newStaffInput(staff), { email: "staff+1@example.test", name: "员工", password: staff.password })
  for (const overrides of [{ grants: [] }, { role: "viewer" }, { email: "two@@example.test" }, { email: "not an email" }, { email: ".a@example.test" }, { name: "a\u0000b" }, { name: " " }, { name: "a".repeat(81) }, { password: "short" }, { password: " ".repeat(14) }, { password: "a".repeat(129) }]) {
    assert.throws(() => newStaffInput({ ...staff, ...overrides }), { status: 400 })
  }
})

test("replacement requires an optimistic version and unambiguous, explicit grants; an empty list revokes all", () => {
  const north = { siteId: "north", role: "viewer" }
  assert.deepEqual(grantsInput({ version: 1, grants: [] }), { version: 1, grants: [] })
  assert.deepEqual(grantsInput({ version: 2, grants: [north] }), { version: 2, grants: [north] })
  for (const input of [{}, { version: 0, grants: [] }, { version: "1", grants: [] }, { version: 1, grants: [north, north] }, { version: 1, grants: [{ ...north, role: "admin" }] }, { version: 1, grants: [{ ...north, channelId: "other" }] }, { version: 1, grants: [null] }, { version: 1, grants: [{ ...north, siteId: " " }] }]) {
    assert.throws(() => grantsInput(input), { status: 400 })
  }
})

test("employee passwords are salted slow hashes; unknown, malformed and incorrect credentials never match", async () => {
  const first = await hashPassword(staff.password), second = await hashPassword(staff.password)
  assert.notEqual(first, second)
  assert.match(first, /^scrypt-v1\$/)
  assert.ok(!first.includes(staff.password))
  assert.equal(await verifyPassword(staff.password, first), true)
  for (const [password, stored] of [[staff.password.trim(), first], [staff.password, null], [staff.password, "invalid"]] as const) {
    assert.equal(await verifyPassword(password, stored), false)
  }
})

test("the staff cookie has a narrow path and absolute lifetime; only one exact cookie is recognized", () => {
  const token = "a1".repeat(32)
  const local = sessionCookie(token, env)
  assert.match(local, /^myfy_team_session=[a-f0-9]{64};/)
  assert.match(local, /; Path=\/team-api(?:;|$)/)
  assert.match(local, /; HttpOnly(?:;|$)/i)
  assert.match(local, /; SameSite=Strict(?:;|$)/i)
  assert.match(local, /; Max-Age=\d+/)
  assert.doesNotMatch(local, /; (?:Domain|Secure)/i)
  assert.match(sessionCookie(token, { ...env, TEAM_ACCESS_ORIGIN: "https://staff.example.test" }), /; Secure(?:;|$)/)
  assert.match(sessionCookie(null, env), /; Max-Age=0(?:;|$)/)
  const cookie = `myfy_team_session=${token}`
  assert.equal(readToken(`other=x; ${cookie}`), token)
  for (const bad of [undefined, `sid=${token}`, `${cookie}; ${cookie}`, "myfy_team_session=x", `myfy_team_session=${token}=x`]) assert.equal(readToken(bad), null)
  assert.match(tokenDigest(token), /^[a-f0-9]{64}$/)
  assert.notEqual(tokenDigest(token), token)
})
