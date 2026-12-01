import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import test from "node:test"

const defaultsPath = new URL("../src/modules/site-studio/defaults.json", import.meta.url)
const schema = () => import("../src/modules/site-studio/design.ts")
const english = { title: "Pendant", description: "Light at the table.", cta: "Browse", collectionTitle: "Dining lights" }
export const fixture = () => ({
  copy: { en: { ...english }, zh: { title: "餐桌吊灯", description: "为餐桌留一盏灯。", cta: "浏览灯具", collectionTitle: "餐厅照明" }, de: { title: "Pendelleuchten", description: "Licht am Tisch.", cta: "Entdecken", collectionTitle: "Tischleuchten" } },
  accent: "#978343", heroImage: "", heroHref: "/store", sections: ["collection", "hero", "guide"], navigation: [{ href: "/about", labels: { en: "Our studio", zh: "工作室", de: "Unser Atelier" } }],
})

test("unpublished templates have distinct genuine brand copy in each language and usable local assets", () => {
  assert.ok(existsSync(defaultsPath), "localized brand defaults must exist")
  const { north, craft } = JSON.parse(readFileSync(defaultsPath, "utf8"))
  for (const locale of ["en", "zh", "de"]) {
    assert.notEqual(north.copy[locale].title, craft.copy[locale].title)
    assert.ok(north.copy[locale].title && craft.copy[locale].title)
  }
  for (const design of [north, craft]) {
    assert.equal(new Set(Object.values(design.copy).map(copy => copy.title)).size, 3)
    if (design.heroImage) assert.ok(existsSync(new URL(`../public${design.heroImage}`, import.meta.url)))
  }
})

test("only the two actual brands participate; both templates validate for their own site", async () => {
  const { isDesign, studioSite } = await schema()
  assert.equal(studioSite("forlz-craft"), "craft")
  assert.equal(studioSite("forlz-north"), "north")
  assert.equal(studioSite("test-shop-b"), null)
  const defaults = JSON.parse(readFileSync(defaultsPath, "utf8"))
  for (const site of ["north", "craft"]) assert.equal(isDesign(defaults[site], site), true)
})

test("accepts site-local or explicitly configured raster media and consumer routes only", async () => {
  const { isDesign } = await schema()
  const cdn = "https://media.example.test/lighting/"
  for (const heroImage of ["", "/themes/forlz-north/lookbook/room.V2.webp", `${cdn}north/room.JPEG`]) {
    for (const heroHref of ["/", "/store", "/products/stonea-pendant", "/categories/home/lighting", "/collections/lighting"]) {
      assert.equal(isDesign({ ...fixture(), heroImage, heroHref }, "north", cdn), true)
    }
  }
  for (const heroImage of [
    "/themes/forlz-craft/room.webp", "/themes/forlz-north/logo.svg", "/themes/forlz-north/%2e/room.jpg", "/themes/forlz-north/../room.jpg",
    "https://media.example.test/lighting-other/room.jpg", `${cdn}room.jpg?t=1`, `${cdn}room.jpg#one`, "https://media.example.test.evil.test/lighting/a.png", "data:image/png;base64,AA", "//other.test/a.png",
  ]) assert.equal(isDesign({ ...fixture(), heroImage }, "north", cdn), false, heroImage)
  assert.equal(isDesign({ ...fixture(), heroImage: `${cdn}a.png` }, "north"), false)
  for (const href of ["https://x.test", "//x.test", "/\\x.test", "/api/delete", "/admin", "/store?to=other", "/de/store", "/products/a%2fb", "/products/..", "javascript:alert(1)"]) {
    assert.equal(isDesign({ ...fixture(), heroHref: href }, "north"), false, href)
    assert.equal(isDesign({ ...fixture(), navigation: [{ href, labels: fixture().navigation[0].labels }] }, "north"), false, href)
  }
})

test("rejects malformed shape, sizing, extra fields and unsafe localized markup instead of partially applying it", async () => {
  const { isDesign } = await schema()
  for (const patch of [
    { sections: [] }, { sections: ["hero", "hero"] }, { sections: ["checkout"] }, { navigation: Array(9).fill(fixture().navigation[0]) },
    { navigation: Array(1) }, { sections: Array(1) }, { navigation: [{ ...fixture().navigation[0], labels: { de: "German" } }] },
    { accent: "#fff;display:none" }, { admin: true }, { copy: { ...fixture().copy, de: { ...english, cta: " " } } },
    { copy: { ...fixture().copy, en: { ...english, title: "x".repeat(121) } } }, { copy: { ...fixture().copy, en: { ...english, description: "<img onerror=1>" } } },
    { copy: { ...fixture().copy, zh: { ...english, description: "a\u0000b" } } }, { copy: { ...fixture().copy, es: english } },
  ]) assert.equal(isDesign({ ...fixture(), ...patch }, "north"), false)
})
