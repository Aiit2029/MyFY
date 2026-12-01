"use client"

import { imageAlt } from "@lib/util/image-alt"
import { HttpTypes } from "@medusajs/types"
import Image from "next/image"
import { useEffect, useMemo, useState } from "react"
import { curateGallery } from "./gallery-selection.mjs"

const CURATED_GALLERY_LIMIT = 8

export default function ImageGallery({
  images,
  product,
  preferredUrl,
}: {
  images: HttpTypes.StoreProductImage[]
  product: HttpTypes.StoreProduct
  preferredUrl?: string
}) {
  const [showAll, setShowAll] = useState(false)
  const [selectedUrl, setSelectedUrl] = useState<string | undefined>(preferredUrl)
  const [lightboxOpen, setLightboxOpen] = useState(false)

  const displayImages = useMemo(() => {
    return curateGallery(images, showAll, CURATED_GALLERY_LIMIT, selectedUrl)
  }, [images, showAll, selectedUrl])

  // Whenever the variant changes to a matched color image, jump straight to it
  useEffect(() => {
    if (preferredUrl) {
      setSelectedUrl(preferredUrl)
    }
  }, [preferredUrl])

  const foundIdx = selectedUrl
    ? displayImages.findIndex((image) => image.url === selectedUrl)
    : 0
  const index = foundIdx >= 0 ? foundIdx : 0
  const current = displayImages[index]
  const move = (delta: number) =>
    setSelectedUrl(
      displayImages[(index + delta + displayImages.length) % displayImages.length]?.url
    )

  useEffect(() => {
    if (!lightboxOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false)
      else if (e.key === "ArrowLeft") move(-1)
      else if (e.key === "ArrowRight") move(1)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  if (!current) return null

  return (
    <section
      aria-label="Product images"
      className="w-full min-w-0 max-w-full flex flex-col gap-3"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault()
          move(event.key === "ArrowLeft" ? -1 : 1)
        }
      }}
    >
      <div
        className="group relative aspect-square w-full bg-[#f3f2ee] rounded-2xl border border-shop-border/70 overflow-hidden"
        data-testid="gallery-main"
      >
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          aria-label="Zoom product image"
          className="relative block w-full h-full cursor-zoom-in"
        >
          <Image
            src={current.url}
            alt={imageAlt(product, current.url, `${product.title} – image ${index + 1}`)}
            fill
            priority={index === 0}
            sizes="(max-width: 1024px) 100vw, 55vw"
            className="object-contain p-2 small:p-4 transition-transform duration-300 group-hover:scale-[1.02]"
          />
        </button>

        {displayImages.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => move(-1)}
              aria-label="Previous image"
              className="absolute left-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-white/90 hover:bg-white text-grey-90 shadow-md border border-grey-20 flex items-center justify-center text-lg transition"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => move(1)}
              aria-label="Next image"
              className="absolute right-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-white/90 hover:bg-white text-grey-90 shadow-md border border-grey-20 flex items-center justify-center text-lg transition"
            >
              ›
            </button>
          </>
        )}

        <div className="absolute bottom-3 inset-x-3 flex items-center justify-between pointer-events-none">
          <span
            aria-live="polite"
            className="rounded-full bg-black/65 text-white backdrop-blur-sm px-3 py-1 text-xs font-medium"
          >
            {index + 1} / {displayImages.length}
          </span>
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="pointer-events-auto rounded-full bg-white/90 hover:bg-white text-grey-90 border border-grey-20 px-3 py-1 text-xs font-medium shadow-sm transition"
          >
            Zoom ⤢
          </button>
        </div>
      </div>

      {displayImages.length > 1 && (
        <div
          className="flex items-center gap-2 overflow-x-auto pb-2 pt-0.5 max-w-full no-scrollbar"
          aria-label="Image thumbnails"
        >
          {displayImages.map((image, n) => {
            const active = n === index
            return (
              <button
                key={`${image.id}-${n}`}
                type="button"
                aria-label={`Show image ${n + 1} of ${displayImages.length}`}
                aria-current={active ? "true" : undefined}
                onClick={() => setSelectedUrl(image.url)}
                className={`relative shrink-0 w-14 h-14 small:w-16 small:h-16 bg-[#f3f2ee] rounded-xl overflow-hidden border-2 transition ${
                  active
                    ? "border-shop-primary ring-2 ring-shop-primary/20"
                    : "border-transparent hover:border-grey-30 opacity-80 hover:opacity-100"
                }`}
              >
                <Image
                  src={image.url}
                  alt=""
                  fill
                  sizes="64px"
                  className="object-cover"
                />
              </button>
            )
          })}
          {images.length > CURATED_GALLERY_LIMIT && (
            <button
              type="button"
              onClick={() => setShowAll((expanded) => !expanded)}
              aria-expanded={showAll}
              className="shrink-0 h-14 small:h-16 px-3 rounded-xl border border-dashed border-shop-primary/40 bg-shop-bg text-[11px] font-medium text-shop-primary hover:bg-shop-muted transition"
            >
              {showAll ? "Show fewer" : `View all ${images.length} images`}
            </button>
          )}
        </div>
      )}

      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full screen product image preview"
          className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 small:p-10"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative w-full max-w-4xl aspect-square max-h-[85vh] bg-white rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Image
              src={current.url}
              alt={imageAlt(product, current.url, product.title)}
              fill
              sizes="90vw"
              className="object-contain p-4"
            />
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close zoom view"
              className="absolute top-4 right-4 h-10 w-10 rounded-full bg-black/75 text-white hover:bg-black flex items-center justify-center text-lg"
            >
              ✕
            </button>
            {displayImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => move(-1)}
                  aria-label="Previous image"
                  className="absolute left-4 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-black/70 text-white hover:bg-black flex items-center justify-center text-xl"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => move(1)}
                  aria-label="Next image"
                  className="absolute right-4 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-black/70 text-white hover:bg-black flex items-center justify-center text-xl"
                >
                  ›
                </button>
              </>
            )}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/70 text-white px-4 py-1 text-xs">
              {index + 1} / {displayImages.length} · Use ← → keys or click outside to close
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
