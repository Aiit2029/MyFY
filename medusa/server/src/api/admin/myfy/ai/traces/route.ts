import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listAiTraces } from "../../../../../ai/trace"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const agent = typeof req.query.agent === "string" && req.query.agent ? req.query.agent : undefined
  const limit = Number(req.query.limit || 50)
  const data = await listAiTraces({ agent, limit: Number.isFinite(limit) ? limit : 50 })
  res.json(data)
}
