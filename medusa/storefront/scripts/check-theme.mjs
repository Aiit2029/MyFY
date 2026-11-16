import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { getTheme } from "../src/themes/index.ts"
export function checkTheme(
  id = process.env.NEXT_PUBLIC_SHOP_THEME,
  publicDir = resolve("public")
) {
  const theme = getTheme(id)
  if (!existsSync(resolve(publicDir, "." + theme.logo.path)))
    throw new Error(
      `Invalid theme "${theme.id}": logo.path file does not exist: ${theme.logo.path}`
    )
  return theme
}
