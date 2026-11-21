"use client"

import { imageAlt } from "@lib/util/image-alt"
import { HttpTypes } from "@medusajs/types"
import Image from "next/image"
import { useState } from "react"

export default function ImageGallery({ images, product }: {
  images: HttpTypes.StoreProductImage[]; product: HttpTypes.StoreProduct
}) {
  const [selectedUrl, setSelectedUrl] = useState<string>()
  const index = Math.max(0, images.findIndex(image => image.url === selectedUrl))
  const current = images[index]
  const move = (delta: number) => setSelectedUrl(images[(index + delta + images.length) % images.length]?.url)
  if (!current) return null
  return <section aria-label="Product images" className="w-full min-w-0" tabIndex={0}
    onKeyDown={event => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault()
        move(event.key === "ArrowLeft" ? -1 : 1)
      }
    }}>
    <div className="relative aspect-square w-full bg-gray-50 rounded overflow-hidden" data-testid="gallery-main">
      <Image src={current.url} alt={imageAlt(product, current.url, `${product.title} – image ${index + 1}`)}
        fill priority={index === 0} sizes="(max-width: 1024px) 100vw, 60vw" className="object-contain" />
    </div>
    {images.length > 1 && <>
      <div className="flex justify-between items-center py-3">
        <button type="button" onClick={() => move(-1)} aria-label="Previous image" className="p-2 border rounded">←</button>
        <span aria-live="polite">{index + 1} / {images.length}</span>
        <button type="button" onClick={() => move(1)} aria-label="Next image" className="p-2 border rounded">→</button>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-2" aria-label="Image thumbnails">
        {images.map((image, n) => <button key={image.id} type="button"
          aria-label={`Show image ${n + 1} of ${images.length}`} aria-current={n === index ? "true" : undefined}
          onClick={() => setSelectedUrl(image.url)}
          className={`relative shrink-0 w-16 h-16 bg-gray-50 rounded border-2 ${n === index ? "border-black" : "border-transparent"}`}>
          <Image src={image.url} alt="" fill sizes="64px" className="object-contain" />
        </button>)}
      </div>
    </>}
  </section>
}
