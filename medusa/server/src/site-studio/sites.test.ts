import assert from "node:assert/strict"
import test from "node:test"
import { configuredSites, requireChannel, requireSite, requireStoreChannel } from "./sites"

const environment = {
  STUDIO_NORTH_CHANNEL_ID: "sc_north_example", STUDIO_CRAFT_CHANNEL_ID: "sc_craft_example",
  STUDIO_NORTH_URL: "https://north.example.test/", STUDIO_CRAFT_URL: "http://localhost:8101",
}
const activeChannels = (ids: string[]) => Promise.resolve(ids.map(id => ({ id, is_disabled: false })))

test("index returns only public descriptors from two explicitly verified active channel IDs", async () => {
  let lookedUp: string[] = []
  const sites = await configuredSites(environment, async ids => { lookedUp = ids; return activeChannels(ids) })
  assert.deepEqual(lookedUp, ["sc_north_example", "sc_craft_example"])
  assert.deepEqual(sites, [
    { id: "north", name: "Forlz North", channelId: "sc_north_example", storefrontUrl: "https://north.example.test" },
    { id: "craft", name: "Forlz Craft", channelId: "sc_craft_example", storefrontUrl: "http://localhost:8101" },
  ])
})

test("ambiguous, absent, disabled or unknown channels disable both sites, never discover by name", async () => {
  const unexpected = async (): Promise<never> => { throw Error("unexpected lookup") }
  for (const id of ["", "  ", "sc_north_example", "sc_bad,id"]) {
    const sites = await configuredSites({ ...environment, STUDIO_CRAFT_CHANNEL_ID: id }, unexpected)
    assert.deepEqual(sites.map(site => site.channelId), [null, null])
    assert.throws(() => requireChannel(sites, "north"), { status: 503 })
  }
  for (const channels of [[], [{ id: environment.STUDIO_NORTH_CHANNEL_ID, is_disabled: false }],
    [{ id: environment.STUDIO_NORTH_CHANNEL_ID, is_disabled: true }, { id: environment.STUDIO_CRAFT_CHANNEL_ID, is_disabled: false }]]) {
    const sites = await configuredSites(environment, async () => channels)
    assert.deepEqual(sites.map(site => site.channelId), [null, null])
  }
})

test("preview URLs are normalized origins without credentials, plain HTTP is loopback-only; shared origin cannot receive drafts", async () => {
  for (const url of [undefined, "javascript:alert(0)", "https://name@north.example.test", "https://north.example.test/other", "https://north.example.test/?q=training", "http://north.example.test", "//north.example.test", "https://*.example.test"]) {
    const sites = await configuredSites({ ...environment, STUDIO_NORTH_URL: url }, activeChannels)
    assert.equal(sites[0].storefrontUrl, null)
    assert.equal(sites[0].channelId, environment.STUDIO_NORTH_CHANNEL_ID)
  }
  const shared = await configuredSites({ ...environment, STUDIO_NORTH_URL: environment.STUDIO_CRAFT_URL + "/" }, activeChannels)
  assert.deepEqual(shared.map(site => site.storefrontUrl), [null, null])
})

test("public read requires the one exact channel assigned by the publishable-key middleware", () => {
  assert.equal(requireSite("north"), "north")
  for (const unknown of ["test-shop-a", "NORTH", "toString", undefined]) {
    assert.throws(() => requireSite(unknown), { status: 404 })
  }
  for (const channels of [undefined, null, "sc_north_example", [], ["sc_craft_example"], ["sc_north_example", "sc_craft_example"], ["sc_north_example", "sc_north_example"]]) {
    assert.throws(() => requireStoreChannel(channels, environment.STUDIO_NORTH_CHANNEL_ID), { status: 404 })
  }
  assert.doesNotThrow(() => requireStoreChannel(["sc_north_example"], environment.STUDIO_NORTH_CHANNEL_ID))
})
