import assert from "node:assert/strict"
import { test } from "node:test"
import { createEmployee, loadTeam, saveGrants, TeamError } from "./api"

const site = { id: "north", name: "Forlz North" }
const grant = { siteId: "north", role: "viewer" as const }
const employee = { id: "employee-1", name: "Ada", email: "ada@example.test", version: 4, grants: [grant] }
const reply = (body: unknown, status = 200) => async () => Response.json(body, { status })

test("reads the owner directory from the current session and retains empty lists", async () => {
  const result = await loadTeam(undefined, async (path, options) => {
    assert.equal(path, "/admin/myfy/team")
    assert.equal(options?.method, "GET")
    assert.equal(options?.credentials, "same-origin")
    assert.equal(options?.mode, "same-origin")
    assert.equal(options?.cache, "no-store")
    assert.equal(options?.redirect, "error")
    return Response.json({ sites: [site], employees: [employee] })
  })
  assert.deepEqual(result, { sites: [site], employees: [employee] })
  assert.deepEqual(await loadTeam(undefined, reply({ sites: [], employees: [] })), { sites: [], employees: [] })
})

test("rejects incomplete or ambiguous grants instead of offering a lossy replacement", async () => {
  const malformed = [
    { sites: [site] }, { sites: [site, site], employees: [] }, { sites: [site], employees: [employee, employee] },
    ...[undefined, [grant, grant], [{ siteId: "craft", role: "catalog" }], [{ siteId: "north", role: "other" }]].map(grants => ({ sites: [site], employees: [{ ...employee, grants }] })),
    { sites: [site], employees: [{ ...employee, version: "4" }] },
  ]
  for (const body of malformed) await assert.rejects(loadTeam(undefined, reply(body)), (error: TeamError) => error.status === 502)
})

test("writes only the target employee's versioned grant list, including an empty list", async () => {
  const result = await saveGrants(employee.id, 4, [], undefined, async (path, options) => {
    assert.equal(path, "/admin/myfy/team/employee-1")
    assert.equal(options?.method, "POST")
    assert.equal(options?.credentials, "same-origin")
    const headers = new Headers(options?.headers)
    assert.equal(headers.get("content-type"), "application/json")
    assert.equal(headers.has("origin"), false)
    assert.deepEqual(JSON.parse(String(options?.body)), { version: 4, grants: [] })
    return Response.json({ id: employee.id, version: 5 })
  })
  assert.equal(result, 5)
  for (const body of [{ id: "other", version: 5 }, { id: employee.id, version: 4 }, {}]) {
    await assert.rejects(saveGrants(employee.id, 4, [], undefined, reply(body)), (error: TeamError) => error.status === 502)
  }
})

test("creates an account without grants and never includes server-provided text in errors", async () => {
  const input = { name: "Ada", email: "ada@example.test", password: "synthetic form input" }
  assert.equal(await createEmployee(input, undefined, async (path, options) => {
    assert.equal(path, "/admin/myfy/team")
    assert.equal(options?.method, "POST")
    const body = JSON.parse(String(options?.body))
    assert.deepEqual(Object.keys(body).sort(), ["email", "name", "password"])
    assert.ok(body.password === input.password)
    return Response.json({ id: "employee-1" }, { status: 201 })
  }), "employee-1")
  await assert.rejects(createEmployee(input, undefined, reply({ message: input.password }, 409)), (error: TeamError) => error.status === 409 && !error.message.includes(input.password))
  for (const status of [401, 403, 404]) await assert.rejects(loadTeam(undefined, reply({}, status)), (error: TeamError) => error.status === status)
})
