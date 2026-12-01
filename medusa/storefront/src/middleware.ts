import redirects from "@lib/seo/redirects.json"
import { matchRedirect } from "@lib/seo/redirects"
import { HttpTypes } from "@medusajs/types"
import { NextRequest, NextResponse } from "next/server"
import { trustedOrigin } from "@modules/site-studio/bridge"

const BACKEND_URL = process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL
const PUBLISHABLE_API_KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
const DEFAULT_REGION = process.env.NEXT_PUBLIC_DEFAULT_REGION || "us"

const regionMapCache = {
  regionMap: new Map<string, HttpTypes.StoreRegion>(),
  regionMapUpdated: Date.now(),
}

async function getRegionMap(cacheId: string) {
  const { regionMap, regionMapUpdated } = regionMapCache

  if (!BACKEND_URL) {
    throw new Error(
      "Middleware.ts: Error fetching regions. Did you set up regions in your Medusa Admin and define a NEXT_PUBLIC_MEDUSA_BACKEND_URL environment variable."
    )
  }

  if (
    !regionMap.keys().next().value ||
    regionMapUpdated < Date.now() - 3600 * 1000
  ) {
    try {
      // Fetch regions from Medusa. We can't use the JS client here because middleware is running on Edge and the client needs a Node environment.
      const response = await fetch(`${BACKEND_URL}/store/regions`, {
        method: "GET",
        headers: {
          "x-publishable-api-key": PUBLISHABLE_API_KEY!,
        },
        next: {
          revalidate: 3600,
          tags: [`regions-${cacheId}`],
        },
        cache: "force-cache",
        signal: AbortSignal.timeout(5000),
      })

      if (!response.ok) {
        throw new Error(`Backend returned ${response.status}`)
      }

      const json = await response.json()
      const { regions } = json

      if (!regions?.length) {
        return regionMapCache.regionMap.size
          ? regionMapCache.regionMap
          : new Map<string, HttpTypes.StoreRegion>()
      }

      // Build a fresh map before swapping so removed countries do not linger.
      const nextMap = new Map<string, HttpTypes.StoreRegion>()
      regions.forEach((region: HttpTypes.StoreRegion) => {
        region.countries?.forEach((c) => {
          if (c.iso_2) {
            nextMap.set(c.iso_2.toLowerCase(), region)
          }
        })
      })

      regionMapCache.regionMap = nextMap
      regionMapCache.regionMapUpdated = Date.now()
    } catch (error) {
      if (regionMapCache.regionMap.size > 0) {
        return regionMapCache.regionMap
      }
      console.error("Middleware.ts: Failed to fetch regions:", error)
      return new Map<string, HttpTypes.StoreRegion>()
    }
  }

  return regionMapCache.regionMap
}

/**
 * Resolves the country code from the URL, falling back to the store default.
 * Not IP-based, so crawlers and AI agents get a stable redirect.
 */
async function getCountryCode(
  request: NextRequest,
  regionMap: Map<string, HttpTypes.StoreRegion | number>
) {
  let countryCode

  const urlCountryCode = request.nextUrl.pathname.split("/")[1]?.toLowerCase()

  if (urlCountryCode && regionMap.has(urlCountryCode)) {
    countryCode = urlCountryCode
  } else if (regionMap.has(DEFAULT_REGION)) {
    countryCode = DEFAULT_REGION
  } else if (regionMap.keys().next().value) {
    countryCode = regionMap.keys().next().value
  }

  return countryCode
}

/**
 * Middleware to handle region selection and onboarding status.
 */
export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname
  const target = matchRedirect(redirects, process.env.NEXT_PUBLIC_BASE_URL || "", path)
  if (target) return NextResponse.redirect(new URL(target, request.url), 301)
  const nested = path.match(/^\/(?:[a-z]{2}\/)?collections\/[^/]+\/products\/([^/]+)\/?$/)
  if (nested) return NextResponse.redirect(new URL(`/products/${nested[1]}`, request.url), 301)
  if (path.startsWith("/.well-known/") || path.includes(".")) {
    return NextResponse.next()
  }

  const cacheIdCookie = request.cookies.get("_medusa_cache_id")
  const cacheId = cacheIdCookie?.value || crypto.randomUUID()

  const regionMap = await getRegionMap(cacheId)
  const countryCode = await getCountryCode(request, regionMap)

  // if the country code is available, use it, otherwise use the default region
  const country = countryCode || DEFAULT_REGION
  const localeHeaders = new Headers(request.headers)
  localeHeaders.set("x-myfy-country", country)
  const forward = { request: { headers: localeHeaders } }
  const firstPathSegment = request.nextUrl.pathname.split("/")[1]?.toLowerCase()
  const urlHasCountry = firstPathSegment === country.toLowerCase()

  // Serve the default region at "/" instead of redirecting, so agents and
  // crawlers get the storefront content directly from the root URL.
  if (urlHasCountry || request.nextUrl.pathname === "/") {
    const response = urlHasCountry
      ? NextResponse.next(forward)
      : NextResponse.rewrite(new URL(`/${country}`, request.url), forward)
    if (/^\/[a-z]{2}\/studio-preview\/?$/.test(path)) {
      const origin = trustedOrigin(process.env.STUDIO_ADMIN_ORIGIN)
      response.headers.set("Content-Security-Policy", `frame-ancestors ${origin || "'none'"}`)
      response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive")
      response.headers.set("Cache-Control", "private, no-store")
    }
    if (!cacheIdCookie) {
      response.cookies.set("_medusa_cache_id", cacheId, {
        maxAge: 60 * 60 * 24,
      })
    }
    return response
  }

  // Serve Shopify URLs and unknown paths internally, preserving real 404 status.
  const url = request.nextUrl.clone()
  url.pathname = `/${country}${path}`
  return NextResponse.rewrite(url, forward)

}

export const config = {
  matcher: [
    "/((?!api|ucp|buy|_next/static|_next/image|favicon.ico|images|assets|png|svg|jpg|jpeg|gif|webp).*)",
  ],
}
