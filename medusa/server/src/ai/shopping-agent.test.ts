import { test } from "node:test"
import assert from "node:assert/strict"
import { localHashEmbedding, resolveAiConfig } from "./llm"
import { buildPolicyDocuments, buildProductDocuments, DEFAULT_STORE_POLICIES, MemoryRagStore, PgRagStore, RagSearchHit, RagStore } from "./rag"
import { runShoppingAgent } from "./shopping-agent"
import { POST } from "../api/store/myfy/chat/route"

process.env.MYFY_DISABLE_PG_TRACE = "1"

test("when checkout is paused, a payment question cannot repeat stale payment promises from the index", async () => {
  const previous = process.env.MYFY_CHECKOUT_PAUSED
  try {
    process.env.MYFY_CHECKOUT_PAUSED = "true"
    for (const [question, expected] of [["Can I pay with a card?", /not accepting payments/i], ["可以用支付宝吗？", /暂不接受付款|暂未开放收款/], ["Welche Zahlungsarten gibt es?", /derzeit keine Zahlungen/i]] as const) {
      const output = await runShoppingAgent({ message: question }, {
        config: resolveAiConfig({}), searchCatalog: async () => [], listCustomerOrders: async () => [],
        ragStore: { upsert: async () => 0, search: async () => [hit("old", "/payment-method", "Pay using Alipay and international cards.")] },
      })
      assert.match(output.reply, expected)
      assert.doesNotMatch(JSON.stringify([output.reply, output.citations]), /Alipay|international cards/i)
    }
  } finally {
    if (previous === undefined) delete process.env.MYFY_CHECKOUT_PAUSED
    else process.env.MYFY_CHECKOUT_PAUSED = previous
  }
})

function hit(id: string, path: string, content: string): RagSearchHit {
  return {
    chunk: {
      id,
      source_id: id,
      source_type: path.startsWith("/products/") ? "product" : "policy",
      handle: id,
      title: id,
      sales_channel_ids: ["*"],
      url_path: path,
      content,
      metadata: {},
    },
    vector_score: 0.5,
    lexical_score: 0.5,
    rrf_score: 0.02,
  }
}

const product = hit("pendant", "/products/pendant", "Opal pendant with brass hardware.")
const privacy = hit("privacy", "/privacy", "Customer data is used to fulfill orders.")
const shipping = hit("shipping", "/shipping", "Standard shipping takes 7–14 business days after processing.")
const returns = hit("returns", "/returns", "Unused fixtures can be returned within 30 days; buyer pays return shipping.")
const card = {
  product_id: "pendant",
  title: "Opal Pendant",
  handle: "pendant",
  thumbnail: null,
  variant_id: "variant-pendant",
  variant_title: "Brass",
  price: 220,
  currency_code: "usd",
  product_url: "/us/products/pendant",
  buy_url: "/buy/variant-pendant:1?context/address_country=US",
}

for (const scenario of [
  { message: "Recommend a pendant under $300 and explain returns", initial: [product, privacy], required: [returns] },
  { message: "推荐预算 300 美元内的吊灯，说明配送和退货政策", initial: [product, shipping], required: [shipping, returns] },
]) {
  test(`Shopping Agent supplies requested policy context despite unrelated initial hits: ${scenario.message}`, async () => {
    const ragStore: RagStore = {
      upsert: async () => 0,
      search: async (query, opts) => {
        assert.equal(opts.salesChannelId, "sc_north")
        if (query === scenario.message) return [...scenario.initial]
        return /return|refund|退货/i.test(query) ? [returns] : [shipping]
      },
    }
    let systemPrompt = ""
    let round = 0
    const output = await runShoppingAgent(
      { message: scenario.message, salesChannelId: "sc_north" },
      {
        ragStore,
        config: resolveAiConfig({ AI_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "offline-test" }),
        searchCatalog: async () => [card],
        listCustomerOrders: async () => [],
        fetchImpl: (async (_url, init) => {
          const request = JSON.parse(String(init?.body))
          systemPrompt = request.messages[0].content
          round++
          return new Response(JSON.stringify({ choices: [{ message: round === 1
            ? { content: null, tool_calls: [{ id: "catalog", type: "function", function: { name: "search_catalog", arguments: '{"query":"pendant","max_price":300}' } }] }
            : { content: "Please review the product and policy sources." } }] }), { status: 200 })
        }) as typeof fetch,
      }
    )
    assert.equal(output.product_cards[0]?.variant_id, "variant-pendant")
    assert.ok(output.citations.some((citation) => citation.url_path === "/products/pendant"))
    for (const policy of scenario.required) {
      assert.ok(output.citations.some((citation) => citation.url_path === policy.chunk.url_path), `Missing ${policy.chunk.url_path}`)
      assert.ok(systemPrompt.includes(policy.chunk.content))
    }
    assert.equal(new Set(output.citations.map((citation) => citation.url_path)).size, output.citations.length)
  })
}

test("Shopping Agent retains product sources if supplemental policy retrieval fails", async () => {
  const message = "Recommend a pendant and explain the return policy"
  const output = await runShoppingAgent({ message, salesChannelId: "sc_north" }, {
    config: resolveAiConfig({}),
    ragStore: {
      upsert: async () => 0,
      search: async (query) => {
        if (query === message) return [product]
        throw new Error("Policy index temporarily unavailable")
      },
    },
    searchCatalog: async () => [card],
    listCustomerOrders: async () => [],
  })
  assert.equal(output.product_cards.length, 1)
  assert.ok(output.citations.some((citation) => citation.url_path === "/products/pendant"))
})

test("Shopping Agent retrieves shipping and returns alongside recommendations from a product-heavy index", async () => {
  const config = resolveAiConfig({})
  const ragStore = new MemoryRagStore()
  const documents = [
    ...buildPolicyDocuments(DEFAULT_STORE_POLICIES),
    ...Array.from({ length: 12 }, (_, index) => buildProductDocuments({
      id: `pendant-${index}`,
      handle: `pendant-${index}`,
      title: `Nordic brass pendant ${index}`,
      description: "Recommended pendant for the dining room under $300 with warm lighting.",
      sales_channel_ids: ["sc_north"],
    })).flat(),
  ]
  await ragStore.upsert(documents.map((document) => ({
    ...document,
    embedding: localHashEmbedding(`${document.title}\n${document.content}`, config.embeddingDim),
  })))
  const output = await runShoppingAgent({
    message: "Recommend a Nordic brass pendant for the dining room under $300 and explain shipping and returns",
    salesChannelId: "sc_north",
  }, {
    config,
    ragStore,
    searchCatalog: async () => [card],
    listCustomerOrders: async () => [],
  })
  assert.equal(output.product_cards.length, 1)
  assert.ok(output.citations.some((citation) => citation.url_path === "/shipping"))
  assert.ok(output.citations.some((citation) => citation.url_path === "/returns"))
})

for (const mode of ["mock", "empty", "unavailable"] as const) {
  test(`Shopping Agent answers English recommendations and policy facts when model is ${mode}`, async () => {
    const output = await runShoppingAgent({
      message: "Recommend a pendant under $300 and explain shipping and returns",
      salesChannelId: "sc_north",
    }, {
      config: mode === "mock"
        ? resolveAiConfig({})
        : resolveAiConfig({ AI_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "offline-test" }),
      ragStore: { upsert: async () => 0, search: async () => [product, shipping, returns] },
      searchCatalog: async () => [card],
      listCustomerOrders: async () => [],
      fetchImpl: (async () => {
        if (mode === "unavailable") throw new Error("Model unavailable")
        return new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), { status: 200 })
      }) as typeof fetch,
    })
    assert.equal(output.product_cards.length, 1)
    assert.ok(output.reply.includes("Opal Pendant"))
    assert.ok(output.reply.includes("220 USD"))
    assert.ok(output.reply.includes(shipping.chunk.content))
    assert.ok(output.reply.includes(returns.chunk.content))
    assert.ok(!/\p{Script=Han}/u.test(output.reply))
    assert.ok(!output.reply.includes("/buy/"))
  })
}

test("Shopping Agent does not invent a missing policy in its English fallback", async () => {
  const output = await runShoppingAgent({ message: "Recommend a pendant and explain returns" }, {
    config: resolveAiConfig({}),
    ragStore: { upsert: async () => 0, search: async () => [product, privacy] },
    searchCatalog: async () => [card],
    listCustomerOrders: async () => [],
  })
  assert.ok(output.reply.includes("Opal Pendant"))
  assert.match(output.reply, /cannot confirm.*returns/i)
  assert.ok(!/30.day|20%|buyer pays/i.test(output.reply))
  assert.ok(!/\p{Script=Han}/u.test(output.reply))
})

test("Store chat returns budget-filtered cards for mixed sentences using the real catalog search", async (context) => {
  const originalProvider = process.env.AI_PROVIDER
  process.env.AI_PROVIDER = "mock"
  context.after(() => {
    if (originalProvider === undefined) delete process.env.AI_PROVIDER
    else process.env.AI_PROVIDER = originalProvider
  })
  context.mock.method(PgRagStore.prototype, "search", async () => [product, shipping, returns])
  context.mock.method(PgRagStore.prototype, "getPolicyChunks", async (path) => [shipping, returns].filter((hit) => hit.chunk.url_path === path))
  let result: Awaited<ReturnType<typeof runShoppingAgent>> | undefined
  const request = {
    body: { message: "Recommend a pendant under $300 and explain shipping and returns", country_code: "us" },
    headers: {},
    ip: "offline-test",
    publishable_key_context: { sales_channel_ids: ["sc_north"] },
    scope: { resolve: () => ({ graph: async () => ({ data: [
      { id: "pendant", title: "Opal Pendant", handle: "pendant", status: "published", sales_channels: [{ id: "sc_north" }],
        variants: [{ id: "variant-pendant", title: "Brass", prices: [{ amount: 220, currency_code: "usd" }] }] },
      { id: "expensive", title: "Grand Pendant", handle: "expensive", status: "published", sales_channels: [{ id: "sc_north" }],
        variants: [{ id: "variant-expensive", prices: [{ amount: 680, currency_code: "usd" }] }] },
      { id: "other-shop", title: "Other Pendant", handle: "other-shop", status: "published", sales_channels: [{ id: "sc_other" }],
        variants: [{ id: "variant-other", prices: [{ amount: 100, currency_code: "usd" }] }] },
    ] }) }) },
  }
  const response = { setHeader: () => {}, json: (body: typeof result) => { result = body } }
  await POST(request as unknown as Parameters<typeof POST>[0], response as unknown as Parameters<typeof POST>[1])
  assert.deepEqual(result?.product_cards.map((entry) => entry.variant_id), ["variant-pendant"])
  assert.ok(result?.reply.includes(shipping.chunk.content))
  assert.ok(result?.reply.includes(returns.chunk.content))
})

test("Shopping Agent reuses completed tools when the next model round fails", async () => {
  let rounds = 0
  let searches = 0
  let orderLookups = 0
  const output = await runShoppingAgent({
    message: "Recommend a pendant and check my order status and returns",
    customerId: "customer-owner",
  }, {
    config: resolveAiConfig({ AI_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "offline-test" }),
    ragStore: { upsert: async () => 0, search: async () => [product, shipping] },
    searchCatalog: async () => { searches++; return [card] },
    listCustomerOrders: async () => {
      orderLookups++
      return [{ id: "order-owner", display_id: 77, status: "pending", total: 220, currency_code: "usd", created_at: "2026-11-28" }]
    },
    fetchImpl: (async () => {
      if (++rounds > 1) throw new Error("Model unavailable after tool execution")
      return new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [
        { id: "search", type: "function", function: { name: "search_catalog", arguments: '{"query":"pendant"}' } },
        { id: "orders", type: "function", function: { name: "lookup_my_orders", arguments: '{}' } },
      ] } }] }), { status: 200 })
    }) as typeof fetch,
  })
  assert.equal(searches, 1)
  assert.equal(orderLookups, 1)
  assert.ok(output.reply.includes("Opal Pendant"))
  assert.ok(output.reply.includes("#77"))
  assert.match(output.reply, /cannot confirm.*returns/i)
  assert.ok(!output.reply.includes("30 days"))
})

for (const message of ["What is the return policy?", "退货政策是什么？"]) {
  test(`Shopping Agent preserves the complete real returns policy in source order: ${message}`, async (context) => {
    const config = resolveAiConfig({})
    const store = new MemoryRagStore()
    const documents = buildPolicyDocuments(DEFAULT_STORE_POLICIES)
    await store.upsert(documents.map((document) => ({ ...document, embedding: localHashEmbedding(document.content, config.embeddingDim) })))
    const search = context.mock.method(store, "search", store.search.bind(store))
    const output = await runShoppingAgent({ message, salesChannelId: "sc_north" }, {
      config,
      ragStore: store,
      searchCatalog: async () => [],
      listCustomerOrders: async () => [],
    })
    const source = DEFAULT_STORE_POLICIES.find((policy) => policy.url_path === "/returns")!
    assert.ok(output.reply.includes(source.content), "Must preserve complete source including fees in original order")
    assert.ok(output.reply.includes("20% in original condition"))
    assert.ok(output.reply.includes("80%–100% after 30 days"))
    assert.ok(!output.reply.includes(source.title))
    if (message.startsWith("What")) assert.ok(!/\p{Script=Han}/u.test(output.reply))
    assert.ok(!/store credit|credit note|贷记|购物金/i.test(output.reply))
    assert.equal(search.mock.callCount(), 1, "Policy completion must not issue another embedding search")
  })
}

test("Shopping Agent cannot infer policy facts from a title-only source", async () => {
  const titleOnly = hit("returns-title", "/returns", "Returns policy / 退货政策")
  titleOnly.chunk.title = titleOnly.chunk.content
  const output = await runShoppingAgent({ message: "What is the return policy?" }, {
    config: resolveAiConfig({}),
    ragStore: { upsert: async () => 0, search: async () => [titleOnly] },
    searchCatalog: async () => [],
    listCustomerOrders: async () => [],
  })
  assert.match(output.reply, /cannot confirm.*returns/i)
  assert.ok(!/30.day|20%|store credit|贷记/i.test(output.reply))
})

test("Policy completion stays within the sales channel and returns stable source order", async () => {
  const config = resolveAiConfig({})
  const store = new MemoryRagStore()
  const docs = buildPolicyDocuments(DEFAULT_STORE_POLICIES)
  const privatePolicy = buildPolicyDocuments([{ id: "private-returns", title: "Private returns", url_path: "/returns", content: "PRIVATE SHOP: unlimited store credit." }])
    .map((chunk) => ({ ...chunk, sales_channel_ids: ["other-shop"] }))
  await store.upsert([...docs.reverse(), ...privatePolicy].map((chunk) => ({ ...chunk, embedding: localHashEmbedding(chunk.content, config.embeddingDim) })))
  const output = await runShoppingAgent({ message: "What is the return policy?", salesChannelId: "north" }, {
    config, ragStore: store, searchCatalog: async () => [], listCustomerOrders: async () => [],
  })
  assert.ok(output.reply.includes(DEFAULT_STORE_POLICIES.find((policy) => policy.url_path === "/returns")!.content))
  assert.ok(!/PRIVATE SHOP|store credit/i.test(output.reply))
  assert.ok(!output.citations.some((citation) => citation.title === "Private returns"))
})

for (const scenario of [
  { message: "Recommend a pendant under $300 and explain shipping and returns. Does this policy offer store credit?", answer: "**Store credit:** No — the returns policy does not mention store credit. It only describes refunds with the restocking deductions above.", expected: /cannot confirm whether store credit is available/i },
  { message: "Recommend a pendant under $300 and explain shipping and returns. Do you offer store credit?", answer: "Yes, we offer store credit.", expected: /cannot confirm whether store credit is available/i },
  { message: "推荐300美元以内吊灯，说明配送退货政策，是否提供购物金？", answer: "不提供购物金，政策没有提到。", expected: /无法确认是否提供购物金/ },
]) {
  test(`Unmentioned store credit remains unknown with real policy evidence: ${scenario.message}`, async () => {
    const store = new MemoryRagStore()
    const config = resolveAiConfig({ AI_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "test-only", AI_EMBEDDING_PROVIDER: "mock" })
    await store.upsert(buildPolicyDocuments(DEFAULT_STORE_POLICIES).map((chunk) => ({ ...chunk, embedding: localHashEmbedding(chunk.content, config.embeddingDim) })))
    const output = await runShoppingAgent({ message: scenario.message, salesChannelId: "north" }, {
      config, ragStore: store, searchCatalog: async () => [card], listCustomerOrders: async () => [],
      fetchImpl: (async () => new Response(JSON.stringify({ choices: [{ message: { content: scenario.answer } }] }), { status: 200 })) as typeof fetch,
    })
    assert.match(output.reply, scenario.expected)
    assert.ok(!output.reply.includes(scenario.answer))
    assert.equal(output.product_cards[0]?.title, "Opal Pendant")
    for (const path of ["/shipping", "/returns"]) {
      assert.ok(output.reply.includes(DEFAULT_STORE_POLICIES.find((policy) => policy.url_path === path)!.content))
      assert.ok(output.citations.some((citation) => citation.url_path === path))
    }
  })
}

test("Explicit future credit policy and unrelated requests keep the model answer", async () => {
  for (const scenario of [
    { message: "Do you offer store credit?", content: "Store credit is available on approved returns.", answer: "Store credit is available on approved returns." },
    { message: "是否提供购物金？", content: "本店不提供购物金。", answer: "本店不提供购物金。" },
    { message: "I have store credit. Recommend a pendant.", content: "Returns accepted in 30 days.", answer: "Please review the pendant options." },
    { message: "What is the return policy?", content: "Returns accepted in 30 days.", answer: "Returns accepted in 30 days." },
  ]) {
    const output = await runShoppingAgent({ message: scenario.message }, {
      config: resolveAiConfig({ AI_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "test-only" }),
      ragStore: { upsert: async () => 0, search: async () => [hit("returns", "/returns", scenario.content)] },
      searchCatalog: async () => [], listCustomerOrders: async () => [],
      fetchImpl: (async () => new Response(JSON.stringify({ choices: [{ message: { content: scenario.answer } }] }), { status: 200 })) as typeof fetch,
    })
    assert.equal(output.reply, scenario.answer)
  }
})

test("Offline store-credit-only question states uncertainty without claiming yes or no", async () => {
  for (const message of ["Do you offer store credit?", "Store credit?", "购物金？"]) {
  const output = await runShoppingAgent({ message }, {
    config: resolveAiConfig({}), ragStore: { upsert: async () => 0, search: async () => [] },
    searchCatalog: async () => [], listCustomerOrders: async () => [],
  })
  assert.match(output.reply, /cannot confirm whether store credit is available|无法确认是否提供购物金/i)
  }
})
