import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getItem } from "../../../../../../team-access/commerce"
import { teamResponse, withSiteAccess } from "../../../../../../team-access/identity"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  await teamResponse(req, res, () => withSiteAccess(req, req.params.site, "orders.read",
    (site, trx) => getItem(trx, site, "orders", req.params.id, req.query)))
}
