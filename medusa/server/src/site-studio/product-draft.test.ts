import assert from "node:assert/strict"
import test from "node:test"
import { MedusaError } from "@medusajs/framework/utils"
import { createSiteProduct, draftInput } from "./product-draft"

const channels = ["sc_example_north", "sc_example_craft"]

function request(site: string, body: unknown, enabled = true) {
  return { params: { site }, body, scope: { resolve(key: string) {
    assert.equal(key, "sales_channel")
    return { listSalesChannels: async () => channels.map(id => ({ id, is_disabled: !enabled })) }
  } } } as never
}

test("only a trimmed, bounded plain title is accepted, never caller-supplied sales or product attributes", () => {
  assert.equal(draftInput({ title: `  ${"灯".repeat(120)}  ` }, channels[0]).title.length, 120)
  for (const body of [null, [], {}, { title: 23 }, { title: "   " }, { title: "a".repeat(121) }, { title: "\tLamp" }, { title: "灯\n具" }, { title: "<b>Lamp</b>" },
    ...["site", "channel", "sales_channel_id", "sales_channels", "status", "variants", "prices", "shipping_profile_id", "metadata", "id", "handle"].map(key => ({ title: "Lamp", [key]: "unexpected" })),
    JSON.parse('{"title":"Lamp","__proto__":{"sales_channels":[]}}'),
  ]) assert.throws(() => draftInput(body, channels[0]), { status: 400 })
})

test("native workflow receives one verified site's exact channel and a non-sellable draft, and only id is returned", async context => {
  const north = process.env.STUDIO_NORTH_CHANNEL_ID, craft = process.env.STUDIO_CRAFT_CHANNEL_ID
  process.env.STUDIO_NORTH_CHANNEL_ID = channels[0]; process.env.STUDIO_CRAFT_CHANNEL_ID = channels[1]
  context.after(() => {
    if (north === undefined) delete process.env.STUDIO_NORTH_CHANNEL_ID; else process.env.STUDIO_NORTH_CHANNEL_ID = north
    if (craft === undefined) delete process.env.STUDIO_CRAFT_CHANNEL_ID; else process.env.STUDIO_CRAFT_CHANNEL_ID = craft
  })
  for (const [index, site] of ["north", "craft"].entries()) {
    const output = await createSiteProduct(request(site, { title: "  Pendelleuchte 灯  " }), async product => {
      assert.deepEqual(product, { title: "Pendelleuchte 灯", status: "draft", sales_channels: [{ id: channels[index] }], options: [{ title: "Default option", values: ["Default option value"] }] })
      return [{ id: "prod_example", unrelated: "not returned" }]
    })
    assert.deepEqual(output, { id: "prod_example" })
  }

  const neverCreate = async () => { assert.fail("workflow must not be called") }
  await assert.rejects(createSiteProduct(request("unknown", { title: "Lamp" }), neverCreate), { status: 404 })
  await assert.rejects(createSiteProduct(request("craft", { title: "Lamp" }, false), neverCreate), { status: 503 })
  await assert.rejects(createSiteProduct(request("craft", { title: "Lamp", sales_channels: [{ id: channels[0] }] }), neverCreate), { status: 400 })
  await assert.rejects(createSiteProduct(request("craft", { title: "Lamp" }), async () => { throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, "private details") }), { status: 409 })
  await assert.rejects(createSiteProduct(request("craft", { title: "Lamp" }), async () => { throw new MedusaError(MedusaError.Types.INVALID_DATA, "Product with handle: lamp, already exists.") }), { status: 409 })
  await assert.rejects(createSiteProduct(request("craft", { title: "Lamp" }), async () => []), { status: 503 })
  process.env.STUDIO_NORTH_CHANNEL_ID = channels[1]
  await assert.rejects(createSiteProduct(request("craft", { title: "Lamp" }), neverCreate), { status: 503 })
})
