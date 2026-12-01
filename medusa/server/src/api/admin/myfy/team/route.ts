import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createEmployee, roster } from "../../../../team-access/admin-api"
import { teamResponse } from "../../../../team-access/identity"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await teamResponse(req, res, () => roster(req))
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await teamResponse(req, res, () => createEmployee(req), 201)
}
