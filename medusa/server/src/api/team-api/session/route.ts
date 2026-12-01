import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { teamResponse } from "../../../team-access/identity"
import { signIn, signOut } from "../../../team-access/identity-login"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  await teamResponse(req, res, () => signIn(req, res))
}

export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  await teamResponse(req, res, () => signOut(req, res))
}
