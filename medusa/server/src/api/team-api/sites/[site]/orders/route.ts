import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listItems } from "../../../../../team-access/commerce"
import { teamResponse, withSiteAccess } from "../../../../../team-access/identity"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  await teamResponse(req, res, () => withSiteAccess(req, req.params.site, "orders.read",
    (site, trx) => listItems(trx, site, "orders", req.query)))
}
