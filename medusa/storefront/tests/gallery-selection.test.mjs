import test from "node:test"
import assert from "node:assert/strict"

const { curateGallery } = await import("../src/modules/products/components/image-gallery/gallery-selection.mjs")

test("curates to eight images while preserving order", () => {
  const images = Array.from({ length: 12 }, (_, index) => ({ id: String(index), url: `/${index}.jpg` }))
  assert.deepEqual(curateGallery(images, false), images.slice(0, 8))
})

test("show all returns every image", () => {
  const images = Array.from({ length: 12 }, (_, index) => ({ id: String(index), url: `/${index}.jpg` }))
  assert.equal(curateGallery(images, true, 8).length, 12)
})

test("short galleries are unchanged", () => {
  const images = [{ id: "1", url: "/1.jpg" }]
  assert.deepEqual(curateGallery(images, false, 8), images)
})

test("the variant image placed first by the resolver remains visible", () => {
  const variantImage = { id: "selected", url: "/selected-color.jpg" }
  const remaining = Array.from({ length: 67 }, (_, index) => ({ id: String(index), url: `/${index}.jpg` }))
  const images = [variantImage, ...remaining]
  assert.equal(curateGallery(images, false)[0], variantImage)
  assert.equal(curateGallery(images, false).length, 8)
  assert.deepEqual(curateGallery(images, true), images)
})

test("empty galleries do not invent an image", () => {
  assert.deepEqual(curateGallery([], false), [])
  assert.deepEqual(curateGallery([], true), [])
})

test("collapsing keeps a selected image outside the initial eight visible", () => {
  const images = Array.from({ length: 68 }, (_, index) => ({ id: String(index), url: `/${index}.jpg` }))
  const visible = curateGallery(images, false, 8, images[67].url)
  assert.equal(visible.length, 8)
  assert.deepEqual(visible.slice(0, 7), images.slice(0, 7))
  assert.equal(visible[7], images[67])
  assert.deepEqual(curateGallery(images, true, 8, images[67].url), images)
})
