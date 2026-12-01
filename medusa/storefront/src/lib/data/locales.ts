"use server"


export type Locale = {
  code: string
  name: string
}

/**
 * Fetches available locales from the backend.
 * Returns null if the endpoint returns 404 (locales not configured).
 */
export const listLocales = async (): Promise<Locale[] | null> => {
  const base = process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL
  const key = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
  if (!base || !key) return null
  try {
    const response = await fetch(new URL("/store/locales", base), { headers: { "x-publishable-api-key": key }, next: { revalidate: 300 } })
    if (!response.ok) return null
    const { locales } = await response.json()
    return Array.isArray(locales) ? locales.filter((entry): entry is Locale => typeof entry?.code === "string") : null
  } catch { return null }
}
