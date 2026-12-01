import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { parseCommand } from "../../../../../site-studio/design"
import { selectedSite, studio, studioResponse } from "../../../../../site-studio/http"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  await studioResponse(res, async () => {
    const { site } = await selectedSite(req)
    return studio(req).readState(site)
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  await studioResponse(res, async () => {
    const { site } = await selectedSite(req)
    const command = parseCommand(req.body, site, process.env.R2_PUBLIC_URL)
    return studio(req).change(site, command)
  })
}
