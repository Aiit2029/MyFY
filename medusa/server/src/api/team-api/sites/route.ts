import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listSiteSummaries } from "../../../team-access/commerce"
import { mySites, teamResponse } from "../../../team-access/identity"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  await teamResponse(req, res, async () => listSiteSummaries(await mySites(req), req.query))
}
