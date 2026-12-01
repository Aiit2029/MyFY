const { test } = require("node:test")
const assert = require("node:assert/strict")
const { extractSandboxUrl, deliveryState } = require("./checkout-once.cjs")

test("resume reaches hydration verification without a shadowed options binding", async () => {
  const fs = require("node:fs")
  const vm = require("node:vm")
  const path = require("node:path")
  let record
  let opened = false
  let closed = false
  const page = { setDefaultTimeout() {}, on() {}, async goto() {}, getByRole() { return { async click() { closed = true } } }, getByTestId(id) { return { id, async click() { opened = true } } } }
  const browser = { async newContext() { return { async newPage() { return page }, async route() {} } }, async close() {} }
  const module = { exports: {} }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "checkout-once.cjs"), "utf8"), {
    module, __dirname, URL, console: { log() {} }, process: { argv: ["--run-once"] },
    require(name) {
      if (name === "node:fs") return { writeFileSync(filename, data) { if (filename.endsWith("result.json")) record = JSON.parse(data) } }
      if (name === "node:module") return { createRequire() { return () => ({ chromium: { async launch() { return browser } }, expect(locator) { return { async toBeVisible() { if (locator.id === "ai-assistant-panel") assert.ok(opened); if (locator.id === "ai-assistant-toggle") assert.ok(closed) }, async toBeEnabled() { throw new Error("Offline stop before add") } } } }) } }
      return require(name)
    },
  })
  await module.exports.run({ resume: true })
  assert.equal(record.stage, "verify-hydration")
  assert.equal(record.requests.length, 0)
  assert.equal(record.checks.hydrationInteraction, true)
})

test("delivery preserves a selected real method and identifies test fees", () => {
  assert.deepEqual(deliveryState([{ text: "Free Standard Shipping $0.00", checked: true }], true), { testCount: 0, preserveDefault: true })
  assert.deepEqual(deliveryState([{ text: "Free Standard Shipping $0.00", checked: false }], false), { testCount: 0, preserveDefault: false })
  assert.equal(deliveryState([{ text: "TEST Shipping $0.00", checked: true }], true).testCount, 1)
  assert.equal(deliveryState([{ text: "Free Shipping", checked: true }, { text: "TEST Express", checked: false }], true).testCount, 1)
  assert.equal(deliveryState([{ text: "Pick up your order", checked: true }], true).preserveDefault, false)
})

test("session extraction supports JSON, Flight text references and escaped HTML payloads", () => {
  const url = "https://openapi-sandbox.dl.alipaydev.com/gateway.do?method=alipay.trade.page.pay&sign=synthetic-local-fixture"
  for (const body of [JSON.stringify({ pay_url: url }), `4:T${url.length.toString(16)},${url}\n`, JSON.stringify(JSON.stringify({ pay_url: url })), JSON.stringify({ pay_url: url }).replaceAll("/", "\\/").replaceAll("&", "\\u0026"), `<script>${JSON.stringify({ pay_url: url }).replaceAll("&", "&amp;")}</script>`]) {
    assert.equal(extractSandboxUrl(body), url)
  }
  assert.equal(extractSandboxUrl(url.replace("openapi-sandbox.dl.alipaydev.com", "openapi.alipay.com")), null)
  assert.equal(extractSandboxUrl(url.replace("page.pay", "wap.pay")), null)
  assert.equal(extractSandboxUrl(url.replace("&sign=synthetic-local-fixture", "")), null)
})
