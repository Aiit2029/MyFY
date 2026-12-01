import assert from "node:assert/strict"
import test from "node:test"
import { northEdit, signatureHandle, startingAmount } from "../src/modules/home/components/north-edition/edit.ts"

const product = (handle, id = handle) => ({ id, handle, title: handle })

test("the dining-room photo only links to its matching signature product", () => {
  const unrelated = product("other-pendant")
  assert.equal(northEdit([unrelated]).signature, null)
  const signature = product(signatureHandle)
  assert.equal(northEdit([unrelated, signature]).signature, signature)
})

test("the homepage selects distinct catalog entries without inventing replacements", () => {
  const signature = product(signatureHandle)
  const ceiling = product("torvella-round-ceiling-light")
  const table = product("orra-table-lamp")
  const pendant = product("stonea-pendant-light")
  const extra = product("another-light")
  const selection = northEdit([signature, ceiling, ceiling, table, pendant, extra, product("", "missing-handle")])
  assert.deepEqual(selection.collection.map(item => item.id), [ceiling.id, table.id, pendant.id, extra.id])
  assert.deepEqual(northEdit([]), {signature: null, collection: []})
  assert.equal(northEdit([signature]).collection.length, 0)
})

test("photo caption uses the lowest real price for the current region or no price", () => {
  const variant = (amount, currency) => ({ calculated_price: { calculated_amount: amount, currency_code: currency } })
  assert.equal(startingAmount([variant(80, "eur"), variant(155, "usd"), variant(140.39, "USD")], "usd"), 140.39)
  assert.equal(startingAmount([variant(0, "usd")], "USD"), 0)
  assert.equal(startingAmount([{}, variant(null, "usd"), variant(29, "eur"), variant(-3, "usd")], "usd"), null)
  assert.equal(startingAmount(null, "usd"), null)
})
