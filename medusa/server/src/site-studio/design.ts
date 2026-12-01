import { z } from "@medusajs/framework/zod"
import { StudioError } from "./errors"
import type { Site } from "./sites"

const text = (max: number) => z.string().max(max).refine(value => !!value.trim() && !/[<>\x00-\x1f\x7f-\x9f]/.test(value))
const localized = <Value extends z.ZodType>(schema: Value) => z.strictObject({ en: schema, zh: schema, de: schema })
const href = z.string().max(512).regex(/^\/(?:store|about|contact|faq|search|account|cart|shipping|returns|warranty|payment-method|privacy|terms|(?:products|collections)\/[a-z0-9][a-z0-9_-]*|categories\/[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*)?$/)
const rasterPath = /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.(?:jpe?g|png|webp|avif)$/i

function allowedImage(image: string, site: Site, cdn?: string): boolean {
  if (image === "") return true
  const localPrefix = `/themes/forlz-${site}/`
  if (image.startsWith(localPrefix)) return rasterPath.test(image.slice(localPrefix.length))
  if (!cdn) return false
  try {
    const base = new URL(cdn)
    if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash || /[\\%\s?#@]/.test(cdn)) return false
    if (cdn !== base.origin && cdn !== `${base.origin}${base.pathname}`) return false
    const prefix = `${base.origin}${base.pathname.replace(/\/$/, "")}/`
    return image.startsWith(prefix) && rasterPath.test(image.slice(prefix.length))
  } catch { return false }
}

const section = z.enum(["hero", "categories", "collection", "guide"])
const designSchema = z.strictObject({
  copy: localized(z.strictObject({ title: text(120), description: text(600), cta: text(64), collectionTitle: text(120) })),
  heroImage: z.string().max(2048), heroHref: href, accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  sections: z.array(section).min(1).max(4).refine(items => new Set(items).size === items.length),
  navigation: z.array(z.strictObject({ href, labels: localized(text(64)) })).max(8),
})

export type Design = z.infer<typeof designSchema>
const revision = z.number().int().nonnegative()
const commandSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("save"), revision, design: designSchema }),
  z.strictObject({ action: z.literal("publish"), revision }),
  z.strictObject({ action: z.literal("rollback"), revision }),
])
export type Command = z.infer<typeof commandSchema>

export function parseCommand(input: unknown, site: Site, cdn?: string): Command {
  const result = commandSchema.safeParse(input)
  if (!result.success) {
    const field = result.error.issues[0]?.path.join(".") || "command"
    throw new StudioError(400, `Invalid site studio field: ${field}`)
  }
  if (result.data.action === "save" && !allowedImage(result.data.design.heroImage, site, cdn)) {
    throw new StudioError(400, "Invalid site studio field: design.heroImage")
  }
  return result.data
}
