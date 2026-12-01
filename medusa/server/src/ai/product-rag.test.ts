import { test } from "node:test"
import assert from "node:assert/strict"
import { buildProductDocuments, PgRagStore } from "./rag"
import indexRag from "../scripts/index-rag"

const handle = "torvella-round-ceiling-light-sculptural-disc-flush-mount-modern-natural-bedroom-lighting"
const boilerplate = "Bulbs are not included and need to be purchased separately."
const description = `<table><tr><td><p><span>Light Source</span></p></td><td><p><span>Integrated LED</span></p></td></tr></table><h2>Your Buying Companion</h2><h3><svg><path /></svg>${boilerplate}</h3>`

test("Torvella RAG reconciles the contradictory buying template only with the verified light-source specification", () => {
  const chunks = buildProductDocuments({ id: "torvella", handle, title: "Torvella", description, sales_channel_ids: ["north"] })
  const content = chunks.map((chunk) => chunk.content).join("\n")
  assert.ok(!content.includes(boilerplate))
  assert.match(content, /Integrated LED/)
  assert.match(content, /built in and included/)
  assert.match(content, /Your Buying Companion/)
})

test("RAG preserves the buying template for other products or absent structured evidence", () => {
  for (const fixture of [
    { handle: "another-light", description },
    { handle, description: description.replace("Integrated LED", "E27") },
    { handle, description: `<p>Integrated LED</p><h2>Your Buying Companion</h2><h3>${boilerplate}</h3>` },
  ]) {
    const content = buildProductDocuments({ id: "product", title: "Light", sales_channel_ids: ["north"], ...fixture })
      .map((chunk) => chunk.content).join("\n")
    assert.ok(content.includes(boilerplate))
  }
})

test("RAG rebuild retires obsolete chunks only for the corrected product after all writes succeed", async (context) => {
  const originalProvider = process.env.AI_PROVIDER
  const originalEmbeddingProvider = process.env.AI_EMBEDDING_PROVIDER
  process.env.AI_PROVIDER = "mock"
  process.env.AI_EMBEDDING_PROVIDER = "mock"
  context.after(() => {
    if (originalProvider === undefined) delete process.env.AI_PROVIDER
    else process.env.AI_PROVIDER = originalProvider
    if (originalEmbeddingProvider === undefined) delete process.env.AI_EMBEDDING_PROVIDER
    else process.env.AI_EMBEDDING_PROVIDER = originalEmbeddingProvider
  })
  const written: string[] = []
  const removed: string[] = []
  let failWrite = false
  context.mock.method(PgRagStore.prototype, "upsert", async (chunks) => {
    if (failWrite) throw new Error("Index write failed")
    written.push(...chunks.map((chunk) => chunk.id))
    return chunks.length
  })
  context.mock.method(PgRagStore.prototype, "pruneProductChunks", async (sourceId, currentIds) => {
    assert.equal(sourceId, "torvella")
    assert.ok(currentIds.length > 0 && currentIds.every((id) => written.includes(id)))
    removed.push(sourceId)
  })
  const args = { container: { resolve: () => ({ graph: async () => ({ data: [
    { id: "torvella", handle, title: "Torvella", description },
    { id: "other", handle: "other", title: "Other", description },
  ] }) }) } } as unknown as Parameters<typeof indexRag>[0]
  await indexRag(args)
  assert.deepEqual(removed, ["torvella"])
  failWrite = true
  await assert.rejects(indexRag(args), /Index write failed/)
  assert.equal(removed.length, 1)
})

test("Product chunk pruning keeps current ids and scopes deletion to one product source", async (context) => {
  const store = new PgRagStore()
  const queries: { sql: string; params: unknown[] }[] = []
  context.mock.method(store as unknown as { getPool: () => Promise<unknown> }, "getPool", async () => ({
    query: async (sql: string, params: unknown[]) => { queries.push({ sql, params }); return { rows: [] } },
  }))
  await store.pruneProductChunks("torvella", [])
  assert.equal(queries.length, 0)
  await store.pruneProductChunks("torvella", ["current-1", "current-2"])
  assert.equal(queries.length, 1)
  assert.match(queries[0].sql, /source_type = 'product' AND source_id = \$1/)
  assert.match(queries[0].sql, /NOT \(id = ANY\(\$2::text\[\]\)\)/)
  assert.deepEqual(queries[0].params, ["torvella", ["current-1", "current-2"]])
})
