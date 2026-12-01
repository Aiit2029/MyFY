import React from "react"
export function useParams() { return { countryCode: "us" } }
export function usePathname() { return "/us/products/synthetic" }
export function useSearchParams() { return new URLSearchParams(location.search) }
export default function Adapter({ src, alt, fill, priority, sizes, href, children, ...props }: any) {
  if (href) return <a href={href} {...props}>{children}</a>
  return <img src={src} alt={alt} sizes={sizes} {...props} style={fill ? { position: "absolute", inset: 0, width: "100%", height: "100%" } : undefined} />
}
