import test from "node:test"
import assert from "node:assert/strict"
import { chooseLanguage, chosenCatalogLocale, marketOptions, languageCookie, safeMarketPath } from "../src/lib/market/preferences.ts"

test("the market suggests a default language without overriding the shopper's explicit choice", () => {
  assert.equal(chooseLanguage(null, "cn"), "zh")
  assert.equal(chooseLanguage(null, "de"), "de")
  assert.equal(chooseLanguage("zh", "us"), "zh")
  assert.equal(chooseLanguage("pl", "us"), "en")
  assert.notEqual(languageCookie("forlz-north"), languageCookie("forlz-craft"))
})

test("only an installed catalog locale is sent to Medusa", () => {
  assert.equal(chosenCatalogLocale("de", [{ code: "en-US" }, { code: "de-DE" }]), "de-DE")
  assert.equal(chosenCatalogLocale("zh", [{ code: "zh-TW" }, { code: "zh-CN" }]), "zh-CN")
  assert.equal(chosenCatalogLocale("de", [{ code: "en-US" }]), null)
})

test("currency belongs to the region, never to a language or guessed conversion", () => {
  const regions = [{ currency_code: "usd", countries: [{ iso_2: "us" }] }, { currency_code: "eur", countries: [{ iso_2: "de" }, { iso_2: "fr" }] }]
  assert.deepEqual(marketOptions(regions), [{ country: "us", currency: "USD" }, { country: "de", currency: "EUR" }, { country: "fr", currency: "EUR" }])
  assert.deepEqual(marketOptions([{ currency_code: "usd", countries: [{ iso_2: "cn" }] }]), [{ country: "cn", currency: "USD" }])
})

test("market changes keep catalog context and never replay checkout, orders or state-changing routes", () => {
  assert.equal(safeMarketPath("/us/store?category=wall&price=under100", "us"), "/store?category=wall&price=under100")
  assert.equal(safeMarketPath("/de/products/lamp?v_id=var_1", "de"), "/products/lamp")
  for(const unsafe of ["/us/cart/add?quantity=1", "/us/checkout/alipay-return", "/us/order/example", "//other.example", "/us/%2f%2felsewhere", "/us/../cart", "/de/store"]) assert.equal(safeMarketPath(unsafe, "us"), "")
})
