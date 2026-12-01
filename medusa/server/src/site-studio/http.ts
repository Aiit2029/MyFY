import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import SiteStudioService, { STUDIO_MODULE } from "../modules/site-studio/service"
import { StudioError } from "./errors"
import { configuredSites, requireChannel, requireSite } from "./sites"

export const studio = (req: MedusaRequest) => req.scope.resolve<SiteStudioService>(STUDIO_MODULE)

export function listSites(req: MedusaRequest) {
  return configuredSites(process.env, ids => req.scope.resolve(Modules.SALES_CHANNEL).listSalesChannels(
    { id: ids }, { select: ["id", "is_disabled"], take: 2 }
  ))
}

export async function selectedSite(req: MedusaRequest) {
  const site = requireSite(req.params.site)
  const channel = requireChannel(await listSites(req), site)
  return { site, channel }
}

export async function studioResponse(res: MedusaResponse, read: () => Promise<unknown>) {
  res.setHeader("Cache-Control", "private, no-store")
  try {
    res.json(await read())
  } catch (error) {
    if (error instanceof StudioError) res.status(error.status).json({ message: error.message })
    else res.status(503).json({ message: "Site studio is unavailable" })
  }
}
