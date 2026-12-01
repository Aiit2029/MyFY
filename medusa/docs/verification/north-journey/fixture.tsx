import React from "react"
import { createRoot } from "react-dom/client"
import VariantImageGallery from "../../../storefront/src/modules/products/components/image-gallery/variant-image-gallery"
import Assistant from "../../../storefront/src/modules/layout/components/ai-shopping-assistant"

const images = Array.from({ length: 68 }, (_, index) => ({ id: `image-${index}`, url: `/image/${index}.svg` }))
const product = { id: "synthetic", title: "Synthetic lighting fixture", images, variants: [{ id: "last", metadata: { myfy_import: { image_urls: [images[67].url] } } }] }
function Fixture() {
  return <main style={{ maxWidth: 660, margin: "auto", padding: 16 }}>
    <h1>Synthetic component verification</h1>
    <p>Actual gallery and assistant components; synthetic images and API.</p>
    <a href="?v_id=last">Select last variant</a>
    <VariantImageGallery product={product as any} />
    <Assistant />
  </main>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
