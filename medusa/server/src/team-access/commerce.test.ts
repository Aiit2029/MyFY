import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import test, { type TestContext } from "node:test"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { createDraft, getItem, listItems, listSiteSummaries } from "./commerce"

const north = { id: "north", name: "North", role: "catalog", channelId: "sc_north" } as const
const craft = { id: "craft", name: "Craft", role: "orders", channelId: "sc_craft" } as const

function database(context: TestContext) {
  const sql = new DatabaseSync(":memory:")
  context.after(() => sql.close())
  sql.exec(`
    create table sales_channel (id text primary key, is_disabled boolean, deleted_at text);
    insert into sales_channel values ('sc_north', false, null), ('sc_craft', false, null),
      ('sc_third', false, null), ('sc_off', true, null), ('sc_removed', false, '2026-11-20');
    create table product (id text primary key, title text, status text, created_at text, deleted_at text, metadata text);
    insert into product values
      ('prod_north', 'Northern light', 'draft', '2026-11-20T12:00:00Z', null, 'internal'),
      ('prod_shared', 'Common light', 'published', '2026-11-20T12:00:00Z', null, 'internal'),
      ('prod_craft', 'Craft light', 'draft', '2026-11-28T12:00:00Z', null, 'internal'),
      ('prod_third', 'Third light', 'published', '2026-11-20T12:00:00Z', null, 'internal'),
      ('prod_retired', 'Removed light', 'published', '2026-11-20T12:00:00Z', '2026-11-28', 'internal');
    create table product_sales_channel (product_id text, sales_channel_id text, deleted_at text);
    insert into product_sales_channel values
      ('prod_north','sc_north',null), ('prod_shared','sc_north',null), ('prod_shared','sc_craft',null),
      ('prod_craft','sc_craft',null), ('prod_craft','sc_north','2026-11-28'), ('prod_third','sc_third',null),
      ('prod_retired','sc_north',null), ('prod_third','sc_off',null), ('prod_third','sc_removed',null);
    create table "order" (id text primary key, sales_channel_id text, display_id integer, custom_display_id text,
      status text, is_draft_order boolean, created_at text, deleted_at text, email text, metadata text);
    insert into "order" values
      ('order_north','sc_north',17,'private','pending',false,'2026-11-22T07:05:06+02:00',null,'sample@example.invalid','internal'),
      ('order_craft','sc_craft',23,'private','completed',false,'2026-11-23T12:00:00Z',null,null,'internal'),
      ('order_third','sc_third',29,'private','pending',false,'2026-11-24T12:00:00Z',null,null,'internal'),
      ('order_draft','sc_north',18,null,'draft',true,'2026-11-25T12:00:00Z',null,null,null),
      ('order_removed','sc_north',19,null,'pending',false,'2026-11-26T12:00:00Z','2026-11-27',null,null),
      ('order_off','sc_off',20,null,'pending',false,'2026-11-26T12:00:00Z',null,null,null),
      ('order_detached',null,21,null,'pending',false,'2026-11-26T12:00:00Z',null,null,null);
  `)
  return { raw: async (statement: string, bindings: (string | number)[]) => ({ rows: sql.prepare(statement).all(...bindings) }) } as unknown as Pick<Knex, "raw">
}

test("my sites projects only id, display name and role and rejects client scope", () => {
  assert.deepEqual(listSiteSummaries([north, craft], {}), { sites: [
    { id: "north", name: "North", role: "catalog" }, { id: "craft", name: "Craft", role: "orders" },
  ] })
  assert.throws(() => listSiteSummaries([north], { channel: "sc_third" }), { status: 400 })
})

test("product pages count only active links in this channel and break timestamp ties consistently", async context => {
  const db = database(context)
  assert.deepEqual(await listItems(db, north, "products", { offset: "0", limit: "1" }), {
    rows: [{ id: "prod_north", title: "Northern light", status: "draft" }], count: 2, offset: 0, limit: 1,
  })
  assert.deepEqual(await listItems(db, north, "products", { offset: "1", limit: "1" }), {
    rows: [{ id: "prod_shared", title: "Common light", status: "published" }], count: 2, offset: 1, limit: 1,
  })
  assert.deepEqual(await listItems(db, craft, "products", {}), { rows: [
    { id: "prod_craft", title: "Craft light", status: "draft" },
    { id: "prod_shared", title: "Common light", status: "published" },
  ], count: 2, offset: 0, limit: 20 })
  assert.deepEqual(await listItems(db, north, "products", { offset: "90" }), { rows: [], count: 2, offset: 90, limit: 20 })
})

test("order lists omit other channels, drafts, deleted orders, and customer information", async context => {
  const db = database(context)
  assert.deepEqual(await listItems(db, north, "orders", {}), {
    rows: [{ id: "order_north", title: "#17", status: "pending" }], count: 1, offset: 0, limit: 20,
  })
  assert.deepEqual(await listItems(db, craft, "orders", {}), {
    rows: [{ id: "order_craft", title: "#23", status: "completed" }], count: 1, offset: 0, limit: 20,
  })
})

test("the read scope never expands for a disabled, deleted or missing channel", async context => {
  const db = database(context)
  for (const channelId of ["sc_off", "sc_removed", "sc_missing"]) {
    for (const resource of ["products", "orders"] as const) {
      assert.deepEqual(await listItems(db, { ...north, channelId }, resource, {}), { rows: [], count: 0, limit: 20, offset: 0 })
    }
  }
})

test("only bounded decimal pagination is accepted, never client-provided scopes, projections or includes", async context => {
  const db = database(context)
  for (const query of [{ fields: "*" }, { include: "customer" }, { sales_channel_id: "sc_craft" }, { site: "craft" },
    { offset: "-1" }, { offset: "9007199254740992" }, { limit: "0" }, { limit: "101" }, { limit: "1e2" },
    { limit: ["1", "2"] }, { limit: { count: "2" } }, { offset: "" }, []]) {
    await assert.rejects(listItems(db, north, "products", query), { status: 400 })
  }
  assert.equal((await listItems(db, north, "orders", { limit: "100" })).limit, 100)
})

test("details project only a scoped summary and UTC creation timestamp", async context => {
  const db = database(context)
  assert.deepEqual(await getItem(db, north, "orders", "order_north", {}), {
    item: { id: "order_north", title: "#17", status: "pending", created_at: "2026-11-22T05:05:06.000Z" },
  })
  assert.deepEqual(await getItem(db, craft, "products", "prod_shared", {}), {
    item: { id: "prod_shared", title: "Common light", status: "published", created_at: "2026-11-20T12:00:00.000Z" },
  })
  await assert.rejects(getItem(db, north, "orders", "order_north", { fields: "email" }), { status: 400 })
  await assert.rejects(getItem(db, north, "orders", "order_north", { limit: "1" }), { status: 400 })
})

test("out-of-scope, deleted, unlinked, and absent records are indistinguishable", async context => {
  const db = database(context)
  for (const [resource, ids] of [["orders", ["order_craft", "order_third", "order_draft", "order_removed", "missing"]],
    ["products", ["prod_craft", "prod_third", "prod_retired", "missing"]]] as const) {
    for (const id of ids) await assert.rejects(getItem(db, north, resource, id, {}), { status: 404, message: "Item not found" })
  }
})

test("workflow receives a new draft on the resolved site only; identical titles do not claim a global handle", async () => {
  const handles = new Set<string>()
  for (const site of [north, craft]) {
    const result = await createDraft(site, { title: "  灯具  " }, {}, async product => {
      const { handle, ...input } = product
      assert.deepEqual(input, { title: "灯具", status: "draft", sales_channels: [{ id: site.channelId }],
        options: [{ title: "Default option", values: ["Default option value"] }] })
      assert.match(handle, /^[a-z0-9-]+$/)
      handles.add(handle)
      return [{ id: "prod_created", metadata: { internal: true } }]
    })
    assert.deepEqual(result, { id: "prod_created" })
  }
  assert.equal(handles.size, 2)
})

test("draft creation cannot set other attributes, target an existing item or override scope via query", async () => {
  const noWorkflow = async () => assert.fail("unexpected workflow call")
  for (const body of [null, [], { title: " " }, { title: 42 }, { title: "a".repeat(121) },
    ...["id", "handle", "status", "sales_channels", "channelId", "site", "variants", "metadata"].map(key => ({ title: "Lamp", [key]: "extra" }))]) {
    await assert.rejects(createDraft(north, body, {}, noWorkflow), { status: 400 })
  }
  for (const query of [{ channel: "sc_craft" }, { fields: "metadata" }, { offset: "1" }]) {
    await assert.rejects(createDraft(north, { title: "Lamp" }, query, noWorkflow), { status: 400 })
  }
  for (const result of [[], [{ id: "" }], [{ id: "prod_1" }, { id: "prod_2" }]]) {
    await assert.rejects(createDraft(north, { title: "Lamp" }, {}, async () => result), { status: 503 })
  }
})
