import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { runInNewContext } from "node:vm"
import ts from "typescript"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"

const require = createRequire(import.meta.url)
const source = readFileSync(new URL("../src/modules/layout/components/ai-shopping-assistant/index.tsx", import.meta.url), "utf8")
const compiled = ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText

function renderReply(content) {
  const exports = {}
  let stateIndex = 0
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "next/navigation") return { useParams: () => ({ countryCode: "us" }), usePathname: () => "/us/products/test" }
      if (name === "react") return {
        ...React,
        useState(initial) {
          const value = stateIndex++ === 0 ? true : Array.isArray(initial) ? [{ role: "assistant", content }] : initial
          return [value, () => {}]
        },
      }
      return require(name)
    },
  })
  return renderToStaticMarkup(React.createElement(exports.default))
}

test("AI reply renders Markdown tables and inline formatting as HTML", () => {
  const html = renderReply("| Fixture | Price |\n| --- | ---: |\n| **Pendant** | $120 |")
  assert.match(html, /<table\b/)
  assert.match(html, /<strong[^>]*>Pendant<\/strong>/)
  assert.equal((html.match(/<td\b/g) ?? []).length, 2)
  assert.doesNotMatch(html, /\| ---/)
})

test("AI reply preserves escaped pipes within a table cell", () => {
  const html = renderReply("| Finish | Price |\n| --- | --- |\n| Brass \\| Black | $120 |")
  assert.equal((html.match(/<td\b/g) ?? []).length, 2)
  assert.match(html, />Brass \| Black<\/td>/)
})

test("AI reply does not treat colon-only text as a Markdown table delimiter", () => {
  const html = renderReply("Hours | Days\n: | :\n9 | 5")
  assert.doesNotMatch(html, /<table\b/)
  assert.match(html, /Hours \| Days/)
})

test("AI reply keeps generated HTML as inert text", () => {
  const html = renderReply('<script>alert(1)</script>\n<img src=x onerror="alert(1)">')
  assert.doesNotMatch(html, /<script\b|<img\b/)
  assert.match(html, /&lt;script&gt;/)
})

test("AI reply makes bare variant checkout paths actionable in prose and tables", () => {
  const html = renderReply("Try /buy/variant_123:1.\n\n| Product | Price | Checkout |\n| --- | --- | --- |\n| Pendant | $120 | /buy/variant_456:2 |")
  assert.match(html, /href="\/buy\/variant_123:1"/)
  assert.match(html, /href="\/buy\/variant_456:2"/)
  assert.equal((html.match(/Quick Checkout →/g) ?? []).length, 2)
})

test("AI reply leaves external and protocol-relative Markdown links inert", () => {
  const html = renderReply("[External](https://example.com/buy/variant_123:1)\n[Disguised](//example.com/buy/variant_123:1)\n[Backslash](/\\example.com/buy/variant_123:1)")
  assert.doesNotMatch(html, /href="[^\"]*example\.com/)
})
