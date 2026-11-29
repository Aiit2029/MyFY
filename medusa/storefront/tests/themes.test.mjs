import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { themes, getTheme, validateTheme } from "../src/themes/index.ts"
import { checkTheme } from "../scripts/check-theme.mjs"
for (const id of Object.keys(themes))
  test(`valid theme and registry lookup: ${id}`, () =>
    assert.equal(getTheme(id), validateTheme(themes[id], id)))
test("unknown theme", () =>
  assert.throws(
    () => getTheme("unknown"),
    /Unknown NEXT_PUBLIC_SHOP_THEME: unknown/
  ))
test("unset theme", () =>
  assert.throws(
    () => getTheme(""),
    /Unknown NEXT_PUBLIC_SHOP_THEME: \(unset\)/
  ))
for (const [name, mutate, field] of [
  ["missing storeName", (t) => delete t.storeName, "storeName"],
  ["missing primary", (t) => delete t.colors.primary, "colors.primary"],
  ["bad hex", (t) => (t.colors.primary = "red"), "colors.primary"],
  ["bad href", (t) => (t.nav[0].href = "javascript:bad"), "nav[0].href"],
  ["empty footer", (t) => (t.footer.columns = []), "footer.columns"],
  ["outside logo", (t) => (t.logo.path = "/other/logo.svg"), "logo.path"],
  ["registry mismatch", (t) => (t.id = "other"), "id"],
  ["missing font", (t) => delete t.font, "font.body"],
  ["empty hero", (t) => (t.hero.title = ""), "hero.title"],
  ["empty nav", (t) => (t.nav = []), "nav"],
  [
    "footer link",
    (t) => (t.footer.columns[0].links[0].href = "bad"),
    "footer.columns[0].links[0].href",
  ],
  ["announcement type", (t) => (t.announcement = 42), "announcement"],
])
  test(name, () => {
    const t = structuredClone(themes["test-shop-a"])
    mutate(t)
    assert.throws(
      () => validateTheme(t, "test-shop-a"),
      (e) => e.message.startsWith(`Invalid theme "test-shop-a": ${field} `)
    )
  })
test("startup rejects missing logo file", () => {
  const dir = mkdtempSync(join(tmpdir(), "theme-test-"))
  try {
    assert.throws(
      () => checkTheme("test-shop-a", dir),
      /logo.path file does not exist: \/themes\/test-shop-a\/logo.svg/
    )
  } finally {
    rmSync(dir, { recursive: true })
  }
})
test('neutral preview theme and optional featured copy validation',()=>{
 const theme=getTheme('preview-neutral')
 assert.equal(theme.storeName,'Store Preview');assert.equal(theme.seoSiteName,'Store Preview')
 assert.deepEqual(theme.nav.map(n=>n.label),['Shop','Search','Cart','Account'])
 assert.equal(theme.footer.contactText,'Preview build — not a live store. Prices in USD.')
 assert.equal(checkTheme('preview-neutral').id,'preview-neutral')
 const clone=structuredClone(theme);delete clone.home;assert.doesNotThrow(()=>validateTheme(clone))
 clone.home={featuredTitle:'',featuredSubtitle:'TEST'};assert.throws(()=>validateTheme(clone),/home.featuredTitle/)
 clone.home={featuredTitle:'TEST',featuredSubtitle:42};assert.throws(()=>validateTheme(clone),/home.featuredSubtitle/)
})
test('flagship demo brand themes (nordic-lumina & atelier-verde) pass full validation and logo check',()=>{
  assert.equal(checkTheme('nordic-lumina').storeName,'Nordic Lumina')
  assert.equal(checkTheme('atelier-verde').storeName,'Atelier Verde')
})
