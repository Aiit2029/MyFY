import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { replaceAccess } from "../../../../../team-access/admin-api"
import { teamResponse } from "../../../../../team-access/identity"

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await teamResponse(req, res, () => replaceAccess(req))
}
