import path from "node:path"
import { readFile } from "node:fs/promises"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  res.set({ "Cache-Control":"no-store", "Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'", "X-Content-Type-Options":"nosniff", "Referrer-Policy":"no-referrer" })
  if (process.env.TEAM_ACCESS_ENABLED !== "true") { res.sendStatus(404); return }
  try { const page = await readFile(path.join(process.cwd(), "static", "team", "index.html"), "utf8"); res.type("html").send(page) }
  catch { res.status(503).type("text").send("Team workspace assets are unavailable") }
}
