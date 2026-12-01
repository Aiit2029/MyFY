import { authorize, type AuthenticatedMedusaRequest, type MedusaResponse } from "@medusajs/framework/http"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { studioResponse } from "../../../../../../site-studio/http"
import { createSiteProduct } from "../../../../../../site-studio/product-draft"

const canCreateProduct = authorize({ resource: "product", operation: "create" })

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await canCreateProduct(req, res, async error => {
    if (error) throw error
    await studioResponse(res, () => createSiteProduct(req, async product => {
      const { result } = await createProductsWorkflow(req.scope).run({ input: { products: [product] } })
      return result
    }))
  })
}
