import { theme as preview } from "./preview-neutral.ts"
import { theme as a } from "./test-shop-a.ts"
import { theme as b } from "./test-shop-b.ts"
import { theme as nordicLumina } from "./nordic-lumina.ts"
import { theme as atelierVerde } from "./atelier-verde.ts"
import { validateTheme } from "./validate.ts"
import type { ShopTheme } from "./types.ts"
export { validateTheme }
export type { ShopTheme }
export const themes: Record<string, ShopTheme> = {
  "preview-neutral": preview,
  "test-shop-a": a,
  "test-shop-b": b,
  "nordic-lumina": nordicLumina,
  "atelier-verde": atelierVerde,
}
export function getTheme(id = process.env.NEXT_PUBLIC_SHOP_THEME): ShopTheme {
  if (!id || !Object.hasOwn(themes, id))
    throw new Error(`Unknown NEXT_PUBLIC_SHOP_THEME: ${id || "(unset)"}`)
  return validateTheme(themes[id], id)
}
