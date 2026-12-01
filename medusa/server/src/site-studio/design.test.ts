import assert from "node:assert/strict"
import test from "node:test"
import { parseCommand } from "./design"
import { sampleDesign } from "./fixtures.test-helper"

const cdn = "https://media.example.test/catalog/"
const save = (design: unknown, base = cdn) => parseCommand({ action: "save", revision: 3, design }, "north", base)

test("saves exactly three translations, section order and explicitly empty navigation", () => {
  const design = { ...sampleDesign(), navigation: [] }
  assert.deepEqual(save(design), { action: "save", revision: 3, design })
  for (const href of ["/", "/store", "/search", "/account", "/products/light-02", "/collections/new_in", "/categories/room/desk"]) {
    assert.doesNotThrow(() => save({ ...design, heroHref: href }))
  }
})

test("accepts brand default, current brand's raster assets and only the configured public CDN prefix", () => {
  for (const heroImage of ["", "/themes/forlz-north/images/pendant.v2.jpg", `${cdn}north/room-2.WEBP`]) {
    assert.doesNotThrow(() => save({ ...sampleDesign(), heroImage }))
  }
  for (const heroImage of ["/themes/forlz-craft/hero.jpg", "/themes/forlz-north/logo.svg", "/themes/forlz-north/../hero.png", "/themes/forlz-north/a.png#x", `${cdn}%2e/hero.png`, `${cdn}a.png?key=abc`, `${cdn}../catalog/hero.png`, `${cdn}a.png\n`, "https://media.example.test/catalogue/a.png", "https://other.example.test/catalog/a.png", "https://name@media.example.test/catalog/a.png", "data:image/png,abc"]) {
    assert.throws(() => save({ ...sampleDesign(), heroImage }), { status: 400 })
  }
  assert.throws(() => save({ ...sampleDesign(), heroImage: `${cdn}a.png` }, ""), { status: 400 })
})

test("CTA and menu use only clean, known, country-neutral storefront routes", () => {
  for (const href of ["//example.test", "/\\example.test", "/products/../store", "/api/status", "/checkout", "/cart/add", "/admin", "/us/store", "/store?preview=1", "/store#x", "/categories/%2froom", "https://example.test/", "/products/one\n"]) {
    const design = sampleDesign()
    assert.throws(() => save({ ...design, heroHref: href }), { status: 400 })
    assert.throws(() => save({ ...design, navigation: [{ ...design.navigation[0], href }] }), { status: 400 })
  }
})

test("rejects incomplete, extra, unsafe and oversized design fields", () => {
  const design = sampleDesign()
  for (const invalid of [
    null, [], { ...design, notes: "internal" }, { ...design, copy: { en: design.copy.en, zh: design.copy.zh } },
    { ...design, copy: { ...design.copy, fr: design.copy.en } },
    ...["", "   ", "<em>Light</em>", "Line\nBreak", "A".repeat(121)].map(title => ({ ...design, copy: { ...design.copy, en: { ...design.copy.en, title } } })),
    { ...design, accent: "red" }, { ...design, accent: "#96442e\n" }, { ...design, sections: [] }, { ...design, sections: ["hero", "hero"] },
    { ...design, sections: ["cart"] }, { ...design, navigation: Array(9).fill(design.navigation[0]) },
    { ...design, navigation: [{ href: "/store", labels: { en: "Store" } }] },
  ]) assert.throws(() => save(invalid), { status: 400 })
})

test("publish and rollback never accept inline designs, revisions are nonnegative safe integers", () => {
  for (const action of ["publish", "rollback"]) {
    assert.deepEqual(parseCommand({ action, revision: 0 }, "north"), { action, revision: 0 })
    assert.throws(() => parseCommand({ action, revision: 0, design: sampleDesign() }, "north"), { status: 400 })
  }
  for (const revision of [undefined, null, "0", -1, 1.5, 2 ** 53]) {
    assert.throws(() => parseCommand({ action: "publish", revision }, "north"), { status: 400 })
  }
  assert.throws(() => parseCommand({ action: "save", revision: 0 }, "north"), { status: 400 })
  assert.throws(() => parseCommand({ action: "remove", revision: 0 }, "north"), { status: 400 })
})
