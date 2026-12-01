import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listSites, studioResponse } from "../../../../site-studio/http"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  await studioResponse(res, async () => ({ sites: await listSites(req) }))
}
