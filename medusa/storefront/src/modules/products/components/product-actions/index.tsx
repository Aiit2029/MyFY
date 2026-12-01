"use client"

import { addToCart } from "@lib/data/cart"
import { notifyCartUpdated } from "@lib/util/cart-events"
import { getProductPrice } from "@lib/util/get-product-price"
import { isVariantInStock } from "@lib/util/inventory"
import { HttpTypes } from "@medusajs/types"
import { Button } from "@modules/common/components/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import OptionSelect from "@modules/products/components/product-actions/option-select"
import { isEqual } from "lodash"
import Image from "next/image"
import { useParams, usePathname, useRouter } from "next/navigation"
import { FormEvent, useEffect, useMemo, useState } from "react"
import ProductPrice from "../product-price"
import MobileActions from "./mobile-actions"

type ProductActionsProps = {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  disabled?: boolean
}

const optionsAsKeymap = (
  variantOptions: HttpTypes.StoreProductVariant["options"]
) => {
  return variantOptions?.reduce((acc: Record<string, string>, varopt) => {
    if (varopt.option_id) acc[varopt.option_id] = varopt.value
    return acc
  }, {})
}

const getDefaultVariant = (product: HttpTypes.StoreProduct) =>
  product.variants?.find(isVariantInStock) ?? product.variants?.[0]

export default function ProductActions({
  product,
  region,
  disabled,
}: ProductActionsProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [options, setOptions] = useState<Record<string, string | undefined>>(
    () => optionsAsKeymap(getDefaultVariant(product)?.options ?? null) ?? {}
  )
  const [isUrlVariantApplied, setIsUrlVariantApplied] = useState(false)
  const [quantity, setQuantity] = useState(1)
  const [isAdding, setIsAdding] = useState(false)
  const [isBuyingNow, setIsBuyingNow] = useState(false)
  const [addedToast, setAddedToast] = useState<{
    variantTitle: string
    qty: number
  } | null>(null)
  const countryCode = useParams().countryCode as string

  const selectedVariant = useMemo(() => {
    if (!product.variants || product.variants.length === 0) {
      return
    }
    return product.variants.find((v) => {
      const variantOptions = optionsAsKeymap(v.options)
      return isEqual(variantOptions, options)
    })
  }, [product.variants, options])

  // P1-2: Only render options that actually offer 2+ choices (single-value options like Finish: Metal stay pre-selected silently)
  const interactiveOptions = useMemo(
    () => (product.options || []).filter((o) => (o.values?.length ?? 0) > 1),
    [product.options]
  )

  const setOptionValue = (optionId: string, value: string) => {
    setOptions((prev) => ({
      ...prev,
      [optionId]: value,
    }))
  }

  const isValidVariant = useMemo(() => {
    return product.variants?.some((v) => {
      const variantOptions = optionsAsKeymap(v.options)
      return isEqual(variantOptions, options)
    })
  }, [product.variants, options])

  useEffect(() => {
    const syncFromUrl = () => {
      const variantId = new URLSearchParams(window.location.search).get("v_id")
      const variant = product.variants?.find((v) => v.id === variantId)
      if (variant) {
        setOptions(optionsAsKeymap(variant.options) ?? {})
      }
      setIsUrlVariantApplied(true)
    }
    syncFromUrl()
    const onSelectColor = (e: Event) => {
      const detail = (e as CustomEvent<{ color?: string }>).detail
      if (!detail?.color) return
      const colorOpt = product.options?.find((o) => /color|colour/i.test(o.title ?? ""))
      if (colorOpt) {
        setOptions((prev) => ({ ...prev, [colorOpt.id]: detail.color }))
      }
    }
    window.addEventListener("forlz:select-color", onSelectColor)
    return () => window.removeEventListener("forlz:select-color", onSelectColor)
  }, [product.variants, product.options])

  useEffect(() => {
    if (!isUrlVariantApplied) return

    const params = new URLSearchParams(window.location.search)
    const value = isValidVariant ? selectedVariant?.id : null

    if (params.get("v_id") === value) return

    if (value) params.set("v_id", value)
    else params.delete("v_id")

    const qs = params.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }, [selectedVariant, isValidVariant, isUrlVariantApplied, pathname, router])

  const inStock = useMemo(() => isVariantInStock(selectedVariant), [selectedVariant])

  const { cheapestPrice, variantPrice } = getProductPrice({
    product,
    variantId: selectedVariant?.id,
  })
  const activePrice = selectedVariant ? variantPrice : cheapestPrice
  const curSymbol = (region.currency_code || "usd").toLowerCase() === "eur" ? "€" : "$"
  const cnyEstimate = useMemo(() => {
    const amt = activePrice?.calculated_price_number
    if (typeof amt !== "number" || !Number.isFinite(amt) || amt <= 0) return null
    const cur = (region.currency_code || "usd").toLowerCase()
    if (cur === "cny") return null
    const rate = cur === "eur" ? 7.8 : 7.2
    return (amt * quantity * rate).toFixed(2)
  }, [activePrice?.calculated_price_number, region.currency_code, quantity])

  const handleAddToCart = async () => {
    if (!selectedVariant?.id) return null
    setIsAdding(true)
    try {
      await addToCart({
        variantId: selectedVariant.id,
        quantity,
        countryCode,
      })
      notifyCartUpdated()
      setAddedToast({
        variantTitle: selectedVariant.title || "Selected option",
        qty: quantity,
      })
    } finally {
      setIsAdding(false)
    }
  }

  const handleBuyNow = async () => {
    if (!selectedVariant?.id) return
    setIsBuyingNow(true)
    try {
      await addToCart({
        variantId: selectedVariant.id,
        quantity,
        countryCode,
      })
      notifyCartUpdated()
      router.push(`/${countryCode}/checkout`)
    } finally {
      setIsBuyingNow(false)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void handleAddToCart()
  }

  const actionDisabled =
    !inStock || !selectedVariant || !!disabled || isAdding || isBuyingNow || !isValidVariant

  return (
    <div className="flex flex-col gap-y-5">
      <div className="rounded-2xl border border-shop-border bg-shop-bg/50 p-4 flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3 flex-wrap">
          <ProductPrice product={product} variant={selectedVariant} />
          {cnyEstimate && (
            <span className="text-xs font-medium text-[#1677ff] bg-[#1677ff]/10 px-2.5 py-1 rounded-full">
              Alipay ≈ ¥{cnyEstimate} CNY
            </span>
          )}
        </div>
        {selectedVariant && isValidVariant && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 font-medium ${
                inStock ? "text-emerald-700" : "text-rose-600"
              }`}
              data-testid="product-availability"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  inStock ? "bg-emerald-500" : "bg-rose-500"
                }`}
              />
              {inStock ? "In stock · Dispatches in 3–5 business days" : "Out of stock"}
            </span>
            <span className="text-grey-50">Free insured shipping over {curSymbol}50</span>
          </div>
        )}
      </div>

      <form
        method="post"
        action={`/${countryCode}/cart/add`}
        onSubmit={handleSubmit}
        className="flex flex-col gap-y-5"
        {...{
          toolname: "add_to_cart",
          tooldescription: "Add the selected product variant to the shopping cart",
        }}
      >
        <input type="hidden" name="product_id" value={product.id} />
        <input
          type="hidden"
          name="variant_id"
          value={isValidVariant ? selectedVariant?.id ?? "" : ""}
        />
        <input type="hidden" name="quantity" value={String(quantity)} />

        {interactiveOptions.length > 0 && (
          <div className="flex flex-col gap-y-4">
            {interactiveOptions.map((option) => (
              <div key={option.id}>
                <OptionSelect
                  option={option}
                  current={options[option.id]}
                  updateOption={setOptionValue}
                  title={option.title ?? ""}
                  name={`options[${option.id}]`}
                  data-testid="product-options"
                  disabled={!!disabled || isAdding || isBuyingNow}
                />
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-3 pt-1">
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center rounded-xl border border-grey-30 bg-white h-12">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="px-3.5 h-full text-grey-70 hover:text-grey-90 text-base font-medium"
              >
                −
              </button>
              <span className="w-8 text-center text-sm font-semibold text-grey-90">
                {quantity}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                className="px-3.5 h-full text-grey-70 hover:text-grey-90 text-base font-medium"
              >
                +
              </button>
            </div>

            <Button
              type="submit"
              disabled={actionDisabled}
              variant="primary"
              className="flex-1 h-12 rounded-xl text-sm font-semibold bg-shop-primary hover:opacity-90 text-white"
              isLoading={isAdding}
              data-testid="add-product-button"
            >
              {!selectedVariant
                ? "Select variant"
                : !inStock || !isValidVariant
                  ? "Out of stock"
                  : addedToast
                    ? "Added to Cart ✓"
                    : "Add to Cart"}
            </Button>
          </div>

          <button
            type="button"
            disabled={actionDisabled}
            onClick={handleBuyNow}
            className="w-full h-12 rounded-xl border border-[#1677ff] bg-[#1677ff] text-white text-sm font-semibold hover:bg-[#0958d9] disabled:opacity-50 transition flex items-center justify-center gap-2 shadow-sm"
            data-testid="buy-now-alipay-button"
          >
            {isBuyingNow ? "Preparing Checkout…" : "Buy Now · Alipay Express Checkout"}
          </button>
        </div>
      </form>

      {/* P0-3: Explicit Added-to-Cart confirmation banner + floating toast */}
      {addedToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="added-to-cart-toast"
          className="rounded-2xl border border-emerald-200 bg-emerald-50/95 p-4 shadow-sm flex flex-col gap-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {product.thumbnail && (
                <div className="relative h-11 w-11 shrink-0 rounded-lg overflow-hidden bg-white border border-emerald-200">
                  <Image
                    src={product.thumbnail}
                    alt={product.title}
                    fill
                    sizes="44px"
                    className="object-cover"
                  />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-900">
                  Added to cart ({addedToast.qty}×)
                </p>
                <p className="text-xs text-emerald-800 truncate">
                  {product.title} · {addedToast.variantTitle}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAddedToast(null)}
              aria-label="Dismiss notification"
              className="text-emerald-700 hover:text-emerald-950 text-sm px-1"
            >
              ✕
            </button>
          </div>
          <div className="flex items-center gap-2">
            <LocalizedClientLink
              href="/cart"
              className="flex-1 text-center rounded-lg border border-emerald-700 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 transition"
            >
              View Cart
            </LocalizedClientLink>
            <LocalizedClientLink
              href="/checkout"
              className="flex-1 text-center rounded-lg bg-[#1677ff] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0958d9] transition"
            >
              Checkout (Alipay) →
            </LocalizedClientLink>
          </div>
        </div>
      )}

      {/* 4-Pillar Lighting Purchase Guarantees */}
      <div className="grid grid-cols-2 gap-2.5 text-xs">
        <LocalizedClientLink
          href="/shipping"
          className="rounded-xl border border-grey-20 bg-white px-3.5 py-2.5 hover:border-shop-primary transition"
        >
          <p className="font-semibold text-grey-90">Free Shipping {curSymbol}50+</p>
          <p className="text-grey-50 mt-0.5">Insured worldwide delivery</p>
        </LocalizedClientLink>
        <LocalizedClientLink
          href="/returns"
          className="rounded-xl border border-grey-20 bg-white px-3.5 py-2.5 hover:border-shop-primary transition"
        >
          <p className="font-semibold text-grey-90">30-Day Returns</p>
          <p className="text-grey-50 mt-0.5">24h free cancel &amp; edits</p>
        </LocalizedClientLink>
        <LocalizedClientLink
          href="/warranty"
          className="rounded-xl border border-grey-20 bg-white px-3.5 py-2.5 hover:border-shop-primary transition"
        >
          <p className="font-semibold text-grey-90">2-Year Warranty</p>
          <p className="text-grey-50 mt-0.5">Direct parts replacement</p>
        </LocalizedClientLink>
        <LocalizedClientLink
          href="/payment-method"
          className="rounded-xl border border-grey-20 bg-white px-3.5 py-2.5 hover:border-shop-primary transition"
        >
          <p className="font-semibold text-grey-90">110V–240V Global</p>
          <p className="text-grey-50 mt-0.5">RSA2 verified Alipay</p>
        </LocalizedClientLink>
      </div>

      <MobileActions
        product={product}
        variant={selectedVariant}
        options={options}
        updateOptions={setOptionValue}
        inStock={inStock}
        handleAddToCart={handleAddToCart}
        isAdding={isAdding}
        added={Boolean(addedToast)}
        show={true}
        optionsDisabled={!!disabled || isAdding}
      />
    </div>
  )
}
