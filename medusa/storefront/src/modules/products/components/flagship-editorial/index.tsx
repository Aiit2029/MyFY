"use client"

import Image from "next/image"
import { useState } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

const COLOR_GROUPS = [
  {
    title: "Whites & Monochrome",
    items: [
      { name: "Classic White", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Classic_White.jpg?v=1790128721&width=540" },
      { name: "Modern White", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Modern_white.jpg?v=1790128721&width=540" },
      { name: "Monochrome White", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Monochrome_white.jpg?v=1790128721&width=540" },
      { name: "Monochrome Black", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Monochrome_black.jpg?v=1790128721&width=540" },
      { name: "Monochrome Blue", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Monochrome_Blue.jpg?v=1790128721&width=540" },
      { name: "Monochrome Green", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Monochrome_green.jpg?v=1790131615&width=540" },
      { name: "Monochrome Burgundy", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Monochrome_burgundy.jpg?v=1790128721&width=540" },
      { name: "Monochrome Pale Blush", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Monochrome_pale_blush.jpg?v=1790128721&width=540" },
    ],
  },
  {
    title: "Soft Hues",
    items: [
      { name: "Hues of Blue", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Hues_of_blue.jpg?v=1790128721&width=540" },
      { name: "Hues of Green", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Hues_of_green.jpg?v=1790128721&width=540" },
      { name: "Hues of Orange", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Hues_of_orange.jpg?v=1790128721&width=540" },
      { name: "Hues of Rose", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Hues_of_rose.jpg?v=1790128721&width=540" },
      { name: "Hues of Red", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Hues_of_red.jpg?v=1790128721&width=540" },
      { name: "Hues of Grey", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Hues_of_grey.jpg?v=1790128721&width=540" },
    ],
  },
  {
    title: "Metallics & Soft Pastels",
    items: [
      { name: "Brass", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Brass.jpg?v=1790128721&width=540" },
      { name: "Copper", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Copper.jpg?v=1790128721&width=540" },
      { name: "Monochrome Pale Pewter", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Monochrome_pale_pewter.jpg?v=1790128721&width=540" },
      { name: "Monochrome Pale Rose", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Monochrome_pale_rose.jpg?v=1790128721&width=540" },
      { name: "Pastels Blue Rose Peach", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Pastels_Blue_Rose_Peach.jpg?v=1790128721&width=540" },
      { name: "Pastels Oyster Blue Peach", img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Pastels_Oyster_Blue_Peach.jpg?v=1790128721&width=540" },
    ],
  },
]

const DETAILS = [
  {
    title: "Concentric Underside",
    caption: "Multi-tier reflective profile shields the bulb directly from seated sightlines.",
    img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/downloaded-image_3.jpg?v=1773279017&width=1000",
  },
  {
    title: "Soft Lower Aperture",
    caption: "Inner diffuser redirects warm downward light cleanly onto dining surfaces.",
    img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/downloaded-image_cb4959c2-741d-4f96-aa63-11e97fb76091.jpg?v=1773279016&width=1000",
  },
  {
    title: "Precision Shade Connection",
    caption: "Minimal matte hardware bridges the upper and lower spun aluminum tiers.",
    img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/downloaded-image_2.jpg?v=1773279016&width=1000",
  },
]

const CUSTOMER_SPACES = [
  {
    caption: "White finish, illuminated above dining table",
    img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/download.jpg?v=1773279313&width=720",
  },
  {
    caption: "Blue finish in sunlit dining room",
    img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/downloaded-image_1_2.jpg?v=1773279314&width=720",
  },
  {
    caption: "Layered blue tones, close-up detail",
    img: "https://cdn.shopify.com/s/files/1/0704/2534/6105/files/downloaded.jpg?v=1773279314&width=720",
  },
]

const SPECS = [
  ["Shade Diameter", "30 cm (11.8″) / 50 cm (19.7″)"],
  ["Body Material", "Spun Aluminum / Matte Lacquered Metal"],
  ["Bulb Base", "E27 Standard Socket (LED recommended)"],
  ["Maximum Wattage", "40W Max (2700K–3000K warm LED ideal)"],
  ["Rated Voltage", "110V – 240V Worldwide Compatible"],
  ["Bulb Included", "No (choose your preferred Kelvin warmth)"],
  ["Suspension Cable", "Adjustable cord up to 150 cm"],
  ["Warranty", "2-Year Forlz North Limited Warranty"],
]

export default function FlagshipEditorial() {
  const [lightingMode, setLightingMode] = useState<"compare" | "day" | "night">("compare")

  const pickColor = (color: string) => {
    window.dispatchEvent(new CustomEvent("forlz:select-color", { detail: { color } }))
    const top = document.getElementById("product-info")
    top?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  return (
    <div className="border-t border-shop-border bg-shop-bg/40">
      {/* 01 / Editorial Overview */}
      <section className="content-container py-16 small:py-20 border-b border-shop-border">
        <div className="grid grid-cols-1 small:grid-cols-2 gap-10 small:gap-16 items-center">
          <figure className="rounded-2xl overflow-hidden bg-white border border-shop-border shadow-sm">
            <div className="relative aspect-square w-full bg-[#f5f7f6]">
              <Image
                src="https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ph5-50cm-Hues_of_blue.jpg?v=1790128721&width=1254"
                alt="Layora 50 cm Danish Design Pendant in Hues of Blue"
                fill
                sizes="(max-width: 1024px) 100vw, 50vw"
                className="object-contain p-4"
              />
            </div>
            <figcaption className="px-5 py-3 text-xs text-grey-50 border-t border-grey-10 text-right">
              50 cm / Hues of Blue shown
            </figcaption>
          </figure>

          <div className="flex flex-col gap-5">
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
              Layora / Architectural Pendant
            </span>
            <h2 className="font-shop-heading text-3xl small:text-5xl font-normal leading-tight text-grey-90">
              Color, built in layers.
            </h2>
            <p className="text-base text-grey-60 leading-relaxed max-w-lg">
              Layora brings architectural depth into the dining or living room through its stacked
              concentric shade silhouette. Every tier is visible from a different angle, giving the
              pendant as much sculptural presence in morning daylight as warm calm when lit after
              dark.
            </p>
            <p className="text-sm text-grey-70 pt-2">
              <strong className="text-grey-90">Two diameters:</strong> 30 cm &amp; 50 cm ·{" "}
              <strong className="text-grey-90">20 curated Nordic finishes</strong>
            </p>
          </div>
        </div>
      </section>

      {/* 02 / Interactive Daylight vs After Dark */}
      <section className="content-container py-16 small:py-20 border-b border-shop-border">
        <div className="flex flex-col small:flex-row small:items-end justify-between gap-4 mb-8">
          <div>
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
              01 / Light &amp; Atmosphere
            </span>
            <h2 className="font-shop-heading text-3xl font-normal text-grey-90 mt-2">
              From daylight to after dark.
            </h2>
            <p className="text-sm text-grey-60 mt-2">
              Compare the Classic White pendant unlit in natural daylight and softly glowing over a
              dining table at night.
            </p>
          </div>

          <div className="inline-flex rounded-full border border-shop-border bg-white p-1 text-xs font-medium w-fit">
            {[
              { id: "compare", label: "Side-by-Side" },
              { id: "day", label: "Daylight" },
              { id: "night", label: "After Dark" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLightingMode(tab.id as "compare" | "day" | "night")}
                className={`px-4 py-1.5 rounded-full transition ${
                  lightingMode === tab.id
                    ? "bg-shop-primary text-white"
                    : "text-grey-70 hover:text-grey-90"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div
          className={`grid gap-6 ${
            lightingMode === "compare" ? "grid-cols-1 small:grid-cols-2" : "grid-cols-1 max-w-3xl mx-auto"
          }`}
        >
          {(lightingMode === "compare" || lightingMode === "day") && (
            <figure className="rounded-2xl overflow-hidden bg-white border border-shop-border">
              <div className="relative aspect-square w-full">
                <Image
                  src="https://cdn.shopify.com/s/files/1/0704/2534/6105/files/1790143994548.jpg?width=1100"
                  alt="White Layora pendant unlit in a daylight dining room"
                  fill
                  sizes="(max-width: 1024px) 100vw, 50vw"
                  className="object-cover"
                />
              </div>
              <figcaption className="px-5 py-3.5 text-xs font-medium text-grey-70 flex justify-between">
                <span>Daylight / Light Off</span>
                <span className="text-grey-50">Matte sculptural silhouette</span>
              </figcaption>
            </figure>
          )}
          {(lightingMode === "compare" || lightingMode === "night") && (
            <figure className="rounded-2xl overflow-hidden bg-white border border-shop-border">
              <div className="relative aspect-square w-full">
                <Image
                  src="https://cdn.shopify.com/s/files/1/0704/2534/6105/files/1790144470004.jpg?width=1100"
                  alt="White Layora pendant illuminated above a dining table after dark"
                  fill
                  sizes="(max-width: 1024px) 100vw, 50vw"
                  className="object-cover"
                />
              </div>
              <figcaption className="px-5 py-3.5 text-xs font-medium text-grey-70 flex justify-between">
                <span>After Dark / Light On</span>
                <span className="text-grey-50">Glare-free warm downward glow</span>
              </figcaption>
            </figure>
          )}
        </div>
      </section>

      {/* 03 / Architectural Details */}
      <section className="content-container py-16 small:py-20 border-b border-shop-border">
        <div className="mb-10 max-w-xl">
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
            02 / Details
          </span>
          <h2 className="font-shop-heading text-3xl font-normal text-grey-90 mt-2">
            A closer look at the layers.
          </h2>
          <p className="text-sm text-grey-60 mt-2">
            From the concentric underside baffle to the upper shade connection, the architecture
            reveals itself at every angle.
          </p>
        </div>

        <div className="grid grid-cols-1 small:grid-cols-3 gap-6">
          {DETAILS.map((d) => (
            <figure
              key={d.title}
              className="rounded-2xl overflow-hidden bg-white border border-shop-border flex flex-col"
            >
              <div className="relative aspect-square w-full bg-[#f5f5f3]">
                <Image
                  src={d.img}
                  alt={d.title}
                  fill
                  sizes="(max-width: 1024px) 100vw, 33vw"
                  className="object-cover"
                />
              </div>
              <figcaption className="p-5">
                <p className="font-semibold text-sm text-grey-90">{d.title}</p>
                <p className="text-xs text-grey-60 mt-1 leading-5">{d.caption}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>

      {/* 04 / In Motion Videos */}
      <section className="content-container py-16 small:py-20 border-b border-shop-border">
        <div className="mb-10 max-w-xl">
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
            03 / In Motion
          </span>
          <h2 className="font-shop-heading text-3xl font-normal text-grey-90 mt-2">
            See the layers from another angle.
          </h2>
        </div>

        <div className="grid grid-cols-1 small:grid-cols-2 gap-6">
          <figure className="rounded-2xl overflow-hidden bg-white border border-shop-border">
            <video
              controls
              playsInline
              preload="metadata"
              aria-label="Layora orange pendant illuminated in motion"
              poster="https://cdn.shopify.com/s/files/1/0704/2534/6105/files/ddd_0d667125-2766-4394-8f50-6b58bcf9f281.webp?v=1774607741&width=1200"
              className="w-full aspect-video object-cover bg-black"
            >
              <source
                src="https://cdn.shopify.com/videos/c/o/v/6047c4aa15f64f0680c554823882c844.mp4"
                type="video/mp4"
              />
            </video>
            <figcaption className="p-4 text-xs text-grey-60">
              <strong className="text-grey-90 mr-1.5">While illuminated</strong>
              Warm orange shade showing layered light diffusion in real motion.
            </figcaption>
          </figure>
          <figure className="rounded-2xl overflow-hidden bg-white border border-shop-border">
            <video
              controls
              playsInline
              preload="metadata"
              aria-label="Layora pendant shade profile and spun aluminum finish up close"
              poster="https://cdn.shopify.com/s/files/1/0704/2534/6105/files/dddd_c74cb3e8-ae0f-4616-a857-4ae17f89f1eb.webp?v=1774607742&width=1200"
              className="w-full aspect-video object-cover bg-black"
            >
              <source
                src="https://cdn.shopify.com/videos/c/o/v/f46dba9f666c438ba326160be6a0ff13.mp4"
                type="video/mp4"
              />
            </video>
            <figcaption className="p-4 text-xs text-grey-60">
              <strong className="text-grey-90 mr-1.5">Up close</strong>
              Real-scale shade profile, spun aluminum thickness, and matte paint texture.
            </figcaption>
          </figure>
        </div>
      </section>

      {/* 05 / Interactive 20-Color Palette */}
      <section className="content-container py-16 small:py-20 border-b border-shop-border">
        <div className="mb-10 max-w-2xl">
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
            04 / Full 20-Color Palette
          </span>
          <h2 className="font-shop-heading text-3xl font-normal text-grey-90 mt-2">
            Click any finish to select it immediately.
          </h2>
          <p className="text-sm text-grey-60 mt-2">
            Every color card below connects directly to our live variant selector and gallery.
          </p>
        </div>

        <div className="flex flex-col gap-10">
          {COLOR_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-grey-70 mb-4">
                {group.title}
              </h3>
              <div className="grid grid-cols-2 xsmall:grid-cols-3 small:grid-cols-6 gap-4">
                {group.items.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    onClick={() => pickColor(c.name)}
                    className="group text-left rounded-xl overflow-hidden bg-white border border-shop-border hover:border-shop-primary hover:shadow-md transition"
                  >
                    <div className="relative aspect-square w-full bg-[#f5f5f3]">
                      <Image
                        src={c.img}
                        alt={`Layora pendant in ${c.name}`}
                        fill
                        sizes="(max-width: 768px) 33vw, 16vw"
                        className="object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                    <p className="px-3 py-2 text-xs font-medium text-grey-80 group-hover:text-shop-primary truncate">
                      {c.name}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 06 / Customer Spaces */}
      <section className="content-container py-16 small:py-20 border-b border-shop-border">
        <div className="mb-8">
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
            05 / In Real Homes
          </span>
          <h2 className="font-shop-heading text-3xl font-normal text-grey-90 mt-2">
            Installed in thoughtful spaces.
          </h2>
        </div>
        <div className="grid grid-cols-1 small:grid-cols-3 gap-6">
          {CUSTOMER_SPACES.map((s) => (
            <figure
              key={s.caption}
              className="rounded-2xl overflow-hidden bg-white border border-shop-border"
            >
              <div className="relative aspect-square w-full">
                <Image
                  src={s.img}
                  alt={s.caption}
                  fill
                  sizes="(max-width: 1024px) 100vw, 33vw"
                  className="object-cover"
                />
              </div>
              <figcaption className="px-4 py-3 text-xs text-grey-60">{s.caption}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      {/* 07 / Size Diagram & Technical Specs */}
      <section className="content-container py-16 small:py-20">
        <div className="grid grid-cols-1 small:grid-cols-[1.1fr_1fr] gap-10 items-start">
          <div className="flex flex-col gap-5">
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-shop-primary">
              06 / Scale &amp; Technical Specifications
            </span>
            <h2 className="font-shop-heading text-3xl font-normal text-grey-90">
              Choose the scale that fits your table.
            </h2>
            <p className="text-sm text-grey-60 leading-relaxed">
              The <strong>30 cm (11.8″)</strong> silhouette shines in pairs over kitchen islands,
              breakfast bars, or bedside tables. The <strong>50 cm (19.7″)</strong> statement
              diameter anchors dining tables seating 4–8 guests.
            </p>
            <div className="relative aspect-[7/3] w-full rounded-2xl overflow-hidden bg-white border border-shop-border">
              <Image
                src="https://cdn.shopify.com/s/files/1/0704/2534/6105/files/fNmJw6MnU.jpg?v=1773281210&width=1400"
                alt="Layora pendant diameter comparison 30 cm vs 50 cm"
                fill
                sizes="(max-width: 1024px) 100vw, 55vw"
                className="object-contain p-3"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-shop-border p-6 small:p-8 shadow-sm">
            <h3 className="font-shop-heading text-xl text-grey-90 mb-4">Technical Details</h3>
            <dl className="divide-y divide-grey-10 text-sm">
              {SPECS.map(([label, val]) => (
                <div key={label} className="py-3 flex justify-between gap-4">
                  <dt className="text-grey-50">{label}</dt>
                  <dd className="text-grey-90 font-medium text-right">{val}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-6 pt-5 border-t border-grey-10 text-xs text-grey-60 space-y-2">
              <p>
                <strong>Before you order:</strong> Bulb is not included. Color tones may vary
                subtly due to monitor calibration. Do not schedule an electrician prior to delivery.
              </p>
              <p>
                Questions? Email{" "}
                <a href="mailto:support@forlz.com" className="underline text-shop-primary">
                  support@forlz.com
                </a>{" "}
                or visit our{" "}
                <LocalizedClientLink href="/contact" className="underline text-shop-primary">
                  Contact page
                </LocalizedClientLink>
                .
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
