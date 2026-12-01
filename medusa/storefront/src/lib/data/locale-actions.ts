"use server"

import { sdk } from "@lib/config"
import { revalidateTag } from "next/cache"
import { cookies as nextCookies } from "next/headers"
import { getAuthHeaders, getCacheTag, getCartId } from "./cookies"
import { getTheme } from "@themes"
import { chosenCatalogLocale, isLanguage, languageCookie } from "@lib/market/preferences"
import { listLocales } from "./locales"
import { getShopLanguage } from "@lib/market/server"

const catalogCookieName = () => `_medusa_locale_${getTheme().id}`

/**
 * Gets the current locale from cookies
 */
export const getLocale = async (): Promise<string | null> => {
  try {
    const cookies = await nextCookies()
    const theme = getTheme().id
    if (theme !== "forlz-north" && theme !== "forlz-craft") return cookies.get(catalogCookieName())?.value || null
    return chosenCatalogLocale(await getShopLanguage(), (await listLocales()) || [])
  } catch {
    return null
  }
}

/**
 * Sets the locale cookie
 */
export const setLocaleCookie = async (locale: string) => {
  const cookies = await nextCookies()
  cookies.set(catalogCookieName(), locale, {
    maxAge: 60 * 60 * 24 * 365, // 1 year
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    secure: process.env.NEXT_PUBLIC_BASE_URL?.startsWith("https://") === true,
  })
}

export async function setShopLanguage(language: string) {
  if (!isLanguage(language)) throw new Error("Unsupported language")
  const installed = (await listLocales()) ?? []
  const locale = chosenCatalogLocale(language, installed)
  if (locale) await updateLocale(locale)
  else await setLocaleCookie("")
  const jar = await nextCookies()
  jar.set(languageCookie(getTheme().id), language, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 31536000, secure: process.env.NEXT_PUBLIC_BASE_URL?.startsWith("https://") === true })
}

/**
 * Updates the locale preference via SDK and stores in cookie.
 * Also updates the cart with the new locale if one exists.
 */
export const updateLocale = async (localeCode: string): Promise<string> => {
  await setLocaleCookie(localeCode)

  // Update cart with the new locale if a cart exists
  const cartId = await getCartId()
  if (cartId) {
    const headers = {
      ...(await getAuthHeaders()),
    }

    await sdk.store.cart.update(cartId, { locale: localeCode }, {}, headers)

    const cartCacheTag = await getCacheTag("carts")
    if (cartCacheTag) {
      revalidateTag(cartCacheTag, { expire: 0 })
    }
  }

  // Revalidate relevant caches to refresh content
  const productsCacheTag = await getCacheTag("products")
  if (productsCacheTag) {
    revalidateTag(productsCacheTag, { expire: 0 })
  }

  const categoriesCacheTag = await getCacheTag("categories")
  if (categoriesCacheTag) {
    revalidateTag(categoriesCacheTag, { expire: 0 })
  }

  const collectionsCacheTag = await getCacheTag("collections")
  if (collectionsCacheTag) {
    revalidateTag(collectionsCacheTag, { expire: 0 })
  }

  return localeCode
}
