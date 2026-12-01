import { Dialog, Transition } from "@headlessui/react"
import { Button, clx } from "@modules/common/components/ui"
import React, { Fragment, useMemo } from "react"
import useToggleState from "@lib/hooks/use-toggle-state"
import ChevronDown from "@modules/common/icons/chevron-down"
import X from "@modules/common/icons/x"
import { getProductPrice } from "@lib/util/get-product-price"
import OptionSelect from "./option-select"
import { HttpTypes } from "@medusajs/types"
import { isSimpleProduct } from "@lib/util/product"
import { useShopLanguage } from "@lib/market/context"
import { label } from "@lib/market/labels"
import { languageTags } from "@lib/market/preferences"

type MobileActionsProps = {
  product: HttpTypes.StoreProduct
  variant?: HttpTypes.StoreProductVariant
  options: Record<string, string | undefined>
  updateOptions: (title: string, value: string) => void
  inStock?: boolean
  hasMarketPrice: boolean
  handleAddToCart: () => void
  isAdding?: boolean
  added?: boolean
  show: boolean
  optionsDisabled: boolean
}

const MobileActions: React.FC<MobileActionsProps> = ({
  product,
  variant,
  options,
  updateOptions,
  inStock,
  hasMarketPrice,
  handleAddToCart,
  isAdding,
  added,
  show,
  optionsDisabled,
}) => {
  const { state, open, close } = useToggleState()
  const language = useShopLanguage()

  const price = getProductPrice({
    product,
    variantId: variant?.id,
  })

  const selectedPrice = useMemo(() => {
    if (!price) return null
    const { variantPrice, cheapestPrice } = price
    return variantPrice || cheapestPrice || null
  }, [price])

  const interactiveOptions = useMemo(
    () => (product.options || []).filter((o) => (o.values?.length ?? 0) > 1),
    [product.options]
  )

  const isSimple = isSimpleProduct(product) || interactiveOptions.length === 0

  const selectedSummary = useMemo(() => {
    const vals = interactiveOptions
      .map((o) => options[o.id])
      .filter((v): v is string => Boolean(v))
    return vals.length ? vals.join(" · ") : "Select options"
  }, [interactiveOptions, options])

  return (
    <>
      <div
        className={clx("small:hidden fixed inset-x-0 bottom-0 z-40 w-full min-w-0", {
          "pointer-events-none": !show,
        })}
      >
        <Transition
          as={Fragment}
          show={show}
          enter="ease-in-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-300"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div
            className="bg-white/95 backdrop-blur-md flex flex-col gap-y-2.5 px-4 py-3 w-full border-t border-grey-20 shadow-[0_-4px_16px_rgba(0,0,0,0.08)]"
            data-testid="mobile-actions"
          >
            <div className="flex items-center justify-between gap-3 min-w-0">
              <span
                className="min-w-0 truncate text-xs font-medium text-grey-80"
                data-testid="mobile-title"
              >
                {product.title}
              </span>
              {hasMarketPrice && selectedPrice && (
                <span className="shrink-0 text-sm font-semibold text-grey-90">
                  {new Intl.NumberFormat(languageTags[language], {style:"currency",currency:selectedPrice.currency_code}).format(selectedPrice.calculated_price_number)}
                </span>
              )}
            </div>
            <div
              className={clx("grid grid-cols-2 w-full gap-2.5", {
                "!grid-cols-1": isSimple,
              })}
            >
              {!isSimple && (
                <Button
                  type="button"
                  onClick={open}
                  variant="secondary"
                  className="w-full min-w-0 h-10 px-3 rounded-xl text-xs"
                  data-testid="mobile-actions-button"
                >
                  <div className="flex items-center justify-between gap-1 w-full min-w-0">
                    <span className="truncate">{selectedSummary}</span>
                    <ChevronDown />
                  </div>
                </Button>
              )}
              <Button
                type="button"
                onClick={handleAddToCart}
                disabled={optionsDisabled || !hasMarketPrice || !inStock || !variant}
                className="w-full min-w-0 h-10 rounded-xl text-xs font-semibold bg-shop-primary text-white"
                isLoading={isAdding}
                data-testid="mobile-cart-button"
              >
                {label(language,!variant
                  ? "Select variant"
                  : !hasMarketPrice ? "Price unavailable"
                  : !inStock
                    ? "Out of stock"
                    : added
                      ? "Added to Cart ✓"
                      : "Add to Cart")}
              </Button>
            </div>
          </div>
        </Transition>
      </div>

      <Transition appear show={state} as={Fragment}>
        <Dialog as="div" className="relative z-[75]" onClose={close}>
          <Transition.Child
            as={Fragment}
            enter="ease-out duration-300"
            enterFrom="opacity-0"
            enterTo="opacity-100"
            leave="ease-in duration-200"
            leaveFrom="opacity-100"
            leaveTo="opacity-0"
          >
            <div className="fixed inset-0 bg-gray-700 bg-opacity-75 backdrop-blur-sm" />
          </Transition.Child>

          <div className="fixed bottom-0 inset-x-0">
            <div className="flex min-h-full h-full items-center justify-center text-center">
              <Transition.Child
                as={Fragment}
                enter="ease-out duration-300"
                enterFrom="opacity-0"
                enterTo="opacity-100"
                leave="ease-in duration-200"
                leaveFrom="opacity-100"
                leaveTo="opacity-0"
              >
                <Dialog.Panel
                  className="w-full max-h-[80vh] overflow-y-auto transform text-left flex flex-col gap-y-3"
                  data-testid="mobile-actions-modal"
                >
                  <div className="w-full flex justify-end pr-4">
                    <button
                      onClick={close}
                      className="bg-white w-10 h-10 rounded-full text-ui-fg-base flex justify-center items-center shadow"
                      data-testid="close-modal-button"
                      aria-label="Close"
                    >
                      <X />
                    </button>
                  </div>
                  <div className="bg-white px-5 py-6 rounded-t-2xl">
                    {interactiveOptions.length > 0 && (
                      <div className="flex flex-col gap-y-5">
                        {interactiveOptions.map((option) => (
                          <div key={option.id}>
                            <OptionSelect
                              option={option}
                              current={options[option.id]}
                              updateOption={updateOptions}
                              title={option.title ?? ""}
                              name={`mobile-options[${option.id}]`}
                              disabled={optionsDisabled}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Dialog.Panel>
              </Transition.Child>
            </div>
          </div>
        </Dialog>
      </Transition>
    </>
  )
}

export default MobileActions
