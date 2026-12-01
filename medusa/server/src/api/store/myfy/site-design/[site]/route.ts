import type { MedusaStoreRequest, MedusaResponse } from "@medusajs/framework/http"
import { selectedSite, studio, studioResponse } from "../../../../../site-studio/http"
import { requireStoreChannel } from "../../../../../site-studio/sites"

export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  await studioResponse(res, async () => {
    const { site, channel } = await selectedSite(req)
    requireStoreChannel(req.publishable_key_context?.sales_channel_ids, channel)
    return { design: await studio(req).readPublished(site) }
  })
}
