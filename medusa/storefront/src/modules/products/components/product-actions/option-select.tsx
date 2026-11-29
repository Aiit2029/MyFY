"use client"

import { HttpTypes } from "@medusajs/types"
import { clx } from "@modules/common/components/ui"
import React, { useMemo, useState } from "react"

type OptionSelectProps = {
  option: HttpTypes.StoreProductOption
  current: string | undefined
  updateOption: (title: string, value: string) => void
  title: string
  name: string
  disabled: boolean
  "data-testid"?: string
}

const COLOR_SWATCH_MAP: Record<string, string> = {
  "classic white": "#f6f5f0",
  "modern white": "#ffffff",
  "monochrome white": "#f3f4f6",
  "monochrome black": "#171717",
  "monochrome blue": "#1d4ed8",
  "monochrome burgundy": "#6b1d2f",
  "monochrome green": "#2f5d50",
  "monochrome pale blush": "#f2d6d0",
  "monochrome pale pewter": "#9ea5ad",
  "monochrome pale rose": "#e5b8bd",
  "hues of blue": "linear-gradient(135deg, #2563eb 0%, #93c5fd 100%)",
  "hues of green": "linear-gradient(135deg, #2f6f4e 0%, #a7d7b8 100%)",
  "hues of orange": "linear-gradient(135deg, #ea580c 0%, #fdba74 100%)",
  "hues of red": "linear-gradient(135deg, #b91c1c 0%, #fca5a5 100%)",
  "hues of rose": "linear-gradient(135deg, #be185d 0%, #f9a8d4 100%)",
  "hues of grey": "linear-gradient(135deg, #4b5563 0%, #d1d5db 100%)",
  "pastels blue rose peach": "linear-gradient(135deg, #93c5fd 0%, #f9a8d4 50%, #fed7aa 100%)",
  "pastels oyster blue peach": "linear-gradient(135deg, #e7e5e4 0%, #93c5fd 50%, #fdba74 100%)",
  brass: "linear-gradient(135deg, #b89146 0%, #e7cf8e 100%)",
  copper: "linear-gradient(135deg, #b8653c 0%, #e3a27d 100%)",
  gold: "linear-gradient(135deg, #c69a3f 0%, #f2de9b 100%)",
  chrome: "linear-gradient(135deg, #9ca3af 0%, #f3f4f6 100%)",
  silver: "linear-gradient(135deg, #9ca3af 0%, #e5e7eb 100%)",
  black: "#18181b",
  white: "#f9fafb",
  amber: "#d97706",
  green: "#2f6f4e",
  blue: "#2563eb",
  red: "#dc2626",
  rose: "#e11d48",
  pink: "#f472b6",
  orange: "#ea580c",
  yellow: "#eab308",
  beige: "#e5dccb",
  travertine: "#d8ccb8",
  walnut: "#5c4033",
  smoked: "#52525b",
  smoke: "#52525b",
  clear: "#eef2f6",
}

function resolveSwatch(value: string): string | null {
  const lower = value.trim().toLowerCase()
  if (COLOR_SWATCH_MAP[lower]) return COLOR_SWATCH_MAP[lower]
  for (const [k, css] of Object.entries(COLOR_SWATCH_MAP)) {
    if (lower.includes(k)) return css
  }
  return null
}

const INITIAL_COLOR_LIMIT = 8

const OptionSelect: React.FC<OptionSelectProps> = ({
  option,
  current,
  updateOption,
  title,
  name,
  "data-testid": dataTestId,
  disabled,
}) => {
  const filteredOptions = useMemo(
    () => (option.values ?? []).map((v) => v.value),
    [option.values]
  )
  const isColorOption = /color|colour/i.test(title)
  const shouldCollapse = isColorOption && filteredOptions.length > INITIAL_COLOR_LIMIT
  const [expanded, setExpanded] = useState(false)

  const visibleOptions = useMemo(() => {
    if (!shouldCollapse || expanded) return filteredOptions
    const head = filteredOptions.slice(0, INITIAL_COLOR_LIMIT)
    if (current && filteredOptions.includes(current) && !head.includes(current)) {
      return [...head.slice(0, INITIAL_COLOR_LIMIT - 1), current]
    }
    return head
  }, [filteredOptions, shouldCollapse, expanded, current])

  return (
    <div className="min-w-0 flex flex-col gap-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-[0.14em] text-grey-60">
          {title}
          {current ? ": " : ""}
          {current && (
            <span className="normal-case tracking-normal font-semibold text-grey-90 text-sm">
              {current}
            </span>
          )}
        </span>
        {shouldCollapse && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-xs font-medium text-shop-primary hover:underline"
          >
            {expanded ? "Show fewer" : `See all ${filteredOptions.length}`}
          </button>
        )}
      </div>

      <fieldset className="min-w-0" disabled={disabled}>
        <legend className="sr-only">{title}</legend>
        <div className="flex flex-wrap gap-2" data-testid={dataTestId}>
          {visibleOptions.map((v) => {
            const id = `${name}-${v}`.replace(/[^A-Za-z0-9_-]/g, "-")
            const active = v === current
            const swatch = isColorOption ? resolveSwatch(v) : null

            return (
              <div key={v} className={isColorOption ? "" : "flex-1 min-w-[110px]"}>
                <input
                  type="radio"
                  id={id}
                  name={name}
                  value={v}
                  checked={active}
                  onChange={() => updateOption(option.id, v)}
                  className="peer sr-only"
                />
                <label
                  htmlFor={id}
                  className={clx(
                    "flex items-center justify-center gap-2 cursor-pointer border text-xs font-medium min-h-9 whitespace-normal break-words text-center rounded-xl px-3 py-1.5 transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-shop-primary peer-focus-visible:ring-offset-1 peer-disabled:cursor-not-allowed",
                    {
                      "border-shop-primary bg-shop-primary text-white shadow-sm": active,
                      "border-grey-20 bg-white text-grey-80 hover:border-grey-50 hover:bg-grey-5": !active,
                    }
                  )}
                  data-testid="option-button"
                >
                  {swatch && (
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full shrink-0 border ${
                        active ? "border-white/70" : "border-black/20"
                      }`}
                      style={{ background: swatch }}
                      aria-hidden="true"
                    />
                  )}
                  <span>{v}</span>
                </label>
              </div>
            )
          })}

          {shouldCollapse && !expanded && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="flex items-center justify-center rounded-xl border border-dashed border-shop-primary/50 bg-shop-bg px-3 py-1.5 text-xs font-medium text-shop-primary hover:bg-shop-muted transition"
            >
              +{filteredOptions.length - visibleOptions.length} more colors
            </button>
          )}
        </div>
      </fieldset>
    </div>
  )
}

export default OptionSelect
