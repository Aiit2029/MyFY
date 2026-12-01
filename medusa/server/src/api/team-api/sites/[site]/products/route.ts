import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { createDraft, listItems } from "../../../../../team-access/commerce"
import { teamResponse, withSiteAccess } from "../../../../../team-access/identity"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  await teamResponse(req, res, () => withSiteAccess(req, req.params.site, "products.read",
    (site, trx) => listItems(trx, site, "products", req.query)))
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  await teamResponse(req, res, () => withSiteAccess(req, req.params.site, "products.create",
    site => createDraft(site, req.body, req.query, async product => {
      const { result } = await createProductsWorkflow(req.scope).run({ input: { products: [product] } })
      return result
    })))
}
