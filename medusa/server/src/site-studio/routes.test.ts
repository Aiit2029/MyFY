import assert from "node:assert/strict"
import test from "node:test"
import { GET as index } from "../api/admin/myfy/site-studio/route"
import { GET as read, POST as write } from "../api/admin/myfy/site-studio/[site]/route"
import { GET as published } from "../api/store/myfy/site-design/[site]/route"
import { sampleDesign } from "./fixtures.test-helper"

const id = (site: string) => `sc_${site}_example`
const visible = sampleDesign("Visible"), secretDraft = sampleDesign("NOT FOR PUBLICATION")
const studio = {
  async readState() { return { revision: 3, draft: secretDraft, published: visible, canRollback: true } },
  async readPublished() { return visible },
  async change() { throw new Error("database internals should not be sent to the browser") },
}

function request(site: string, service = studio, channels?: unknown, body?: unknown) {
  return {
    params: { site }, body,
    auth_context: { actor_type: "user", actor_id: "synthetic_admin" },
    publishable_key_context: { sales_channel_ids: channels },
    scope: {
      resolve(key: string) {
        if (key === "myfySiteStudio") return service
        if (key === "sales_channel") return { listSalesChannels: async (filter: { id: string[] }) => filter.id.map(channelId => ({ id: channelId, is_disabled: false })) }
        throw Error("unexpected dependency")
      },
    },
  } as never
}

function response() {
  return {
    code: 200, headers: {} as Record<string, string>, data: undefined as unknown,
    setHeader(key: string, value: string) { this.headers[key] = value },
    status(code: number) { this.code = code; return this },
    json(data: unknown) { this.data = data; return this },
  }
}

test("public route never calls the draft reader or honors a client-supplied site/channel override", async context => {
  context.mock.method(studio, "readState", async () => { throw Error("must never touch drafts") })
  const publicRead = context.mock.method(studio, "readPublished")
  const oldNorth = process.env.STUDIO_NORTH_CHANNEL_ID, oldCraft = process.env.STUDIO_CRAFT_CHANNEL_ID
  process.env.STUDIO_NORTH_CHANNEL_ID = id("north"); process.env.STUDIO_CRAFT_CHANNEL_ID = id("craft")
  context.after(() => restoreEnvironment(oldNorth, oldCraft))
  const ok = response()
  await published(request("north", studio, [id("north")]), ok as never)
  assert.deepEqual(ok.data, { design: visible })
  assert.match(ok.headers["Cache-Control"], /no-store/)
  for (const [site, channels] of [["craft", [id("north")]], ["north", undefined], ["north", [id("north"), id("craft")]], ["unknown", [id("north")]]] as const) {
    const denied = response()
    await published(request(site, studio, channels, { site, channelId: id("north") }), denied as never)
    assert.equal(denied.code, 404)
    assert.deepEqual(denied.data, { message: "Site not found" })
  }
  assert.equal(publicRead.mock.callCount(), 1)
})

function restoreEnvironment(north: string | undefined, craft: string | undefined) {
  if (north === undefined) delete process.env.STUDIO_NORTH_CHANNEL_ID
  else process.env.STUDIO_NORTH_CHANNEL_ID = north
  if (craft === undefined) delete process.env.STUDIO_CRAFT_CHANNEL_ID
  else process.env.STUDIO_CRAFT_CHANNEL_ID = craft
}

test("admin routes return current private state; unavailable mapping disables every detail and write", async context => {
  const oldNorth = process.env.STUDIO_NORTH_CHANNEL_ID, oldCraft = process.env.STUDIO_CRAFT_CHANNEL_ID
  process.env.STUDIO_NORTH_CHANNEL_ID = id("north"); process.env.STUDIO_CRAFT_CHANNEL_ID = id("craft")
  context.after(() => restoreEnvironment(oldNorth, oldCraft))
  const current = response()
  await read(request("north"), current as never)
  assert.deepEqual(current.data, await studio.readState())
  assert.match(current.headers["Cache-Control"], /no-store/)
  const invalid = response()
  await write(request("north", studio, undefined, { action: "publish", revision: 3, design: secretDraft }), invalid as never)
  assert.equal(invalid.code, 400)
  const failed = response()
  await write(request("north", studio, undefined, { action: "publish", revision: 3 }), failed as never)
  assert.equal(failed.code, 503)
  assert.ok(!JSON.stringify(failed.data).includes("database internals"))
  delete process.env.STUDIO_CRAFT_CHANNEL_ID
  const disabled = response()
  await index(request(""), disabled as never)
  assert.deepEqual((disabled.data as { sites: { channelId: string | null }[] }).sites.map(site => site.channelId), [null, null])
  for (const route of [read, write, published]) {
    const unavailable = response()
    await route(request("north", studio, [id("north")]), unavailable as never)
    assert.equal(unavailable.code, 503)
  }
})
