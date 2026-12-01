import type { MedusaRequest } from "@medusajs/framework/http"
import { MedusaError, ProductStatus } from "@medusajs/framework/utils"
import { StudioError } from "./errors"
import { selectedSite } from "./http"

export function draftInput(body: unknown, channel: string) {
  if (body === null || typeof body !== "object" || Object.keys(body).length !== 1 || Object.keys(body)[0] !== "title" || !("title" in body)) {
    throw new StudioError(400, "Only a product title is accepted")
  }
  const raw = body.title
  if (typeof raw !== "string" || /[<>\x00-\x1f\x7f-\x9f]/.test(raw)) throw new StudioError(400, "Invalid product title")
  const title = raw.trim()
  if (!title || title.length > 120) throw new StudioError(400, "Invalid product title")
  return { title, status: ProductStatus.DRAFT, sales_channels: [{ id: channel }], options: [{ title: "Default option", values: ["Default option value"] }] }
}

type Create = (product: ReturnType<typeof draftInput>) => Promise<{ id: string }[]>

export async function createSiteProduct(req: MedusaRequest, create: Create): Promise<{ id: string }> {
  const { channel } = await selectedSite(req)
  const product = draftInput(req.body, channel)
  try {
    const created = await create(product)
    if (created.length !== 1 || typeof created[0]?.id !== "string" || !created[0].id) throw new StudioError(503, "Could not confirm creation of the product draft")
    return { id: created[0].id }
  } catch (error) {
    if (MedusaError.isMedusaError(error) && (error.type === MedusaError.Types.DUPLICATE_ERROR ||
      (error.type === MedusaError.Types.INVALID_DATA && /^Product with handle: .+, already exists\.$/.test(error.message)))) {
      throw new StudioError(409, "A product with that handle already exists")
    }
    throw error
  }
}
