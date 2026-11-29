import { handleMcpRequest } from "@lib/ucp/mcp"
import { checkRateLimit, requestClientKey } from "@lib/util/rate-limit"

export const POST = (request: Request) => {
  const rate = checkRateLimit(requestClientKey(request, "ucp-mcp"), 60, 60_000)
  if (!rate.allowed) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32029, message: "Rate limit exceeded" } },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" } }
    )
  }
  return handleMcpRequest(request)
}

export const GET = () =>
  new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } })
