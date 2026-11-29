export type AiProviderName = "deepseek" | "openai" | "gemini" | "mock"

export interface AiConfig {
  provider: AiProviderName
  apiKey: string
  baseUrl: string
  model: string
  visionProvider: AiProviderName
  visionApiKey: string
  visionBaseUrl: string
  visionModel: string
  embeddingProvider: AiProviderName
  embeddingApiKey: string
  embeddingBaseUrl: string
  embeddingModel: string
  embeddingDim: number
}

const PROVIDER_DEFAULTS: Record<Exclude<AiProviderName, "mock">, { baseUrl: string; model: string; visionModel: string; embeddingModel: string }> = {
  deepseek: {
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    visionModel: "deepseek-chat",
    embeddingModel: "",
  },
  openai: {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    visionModel: "gpt-4o-mini",
    embeddingModel: "text-embedding-3-small",
  },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
    visionModel: "gemini-2.5-flash",
    embeddingModel: "text-embedding-004",
  },
}

function pickProvider(raw: string | undefined, env: NodeJS.ProcessEnv): AiProviderName {
  const norm = (raw || "").trim().toLowerCase()
  if (norm === "deepseek" || norm === "openai" || norm === "gemini" || norm === "mock") return norm
  if (env.AI_API_KEY) return "deepseek"
  if (env.DEEPSEEK_API_KEY) return "deepseek"
  if (env.GEMINI_API_KEY) return "gemini"
  if (env.OPENAI_API_KEY) return "openai"
  return "mock"
}

function keyFor(provider: AiProviderName, explicit: string | undefined, env: NodeJS.ProcessEnv): string {
  if (provider === "mock") return ""
  if (explicit) return explicit.trim()
  if (provider === "deepseek") return (env.DEEPSEEK_API_KEY || "").trim()
  if (provider === "openai") return (env.OPENAI_API_KEY || "").trim()
  if (provider === "gemini") return (env.GEMINI_API_KEY || "").trim()
  return ""
}

export function resolveAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const desired = pickProvider(env.AI_PROVIDER, env)
  const apiKey = keyFor(desired, env.AI_API_KEY, env)
  const provider: AiProviderName = desired !== "mock" && apiKey ? desired : "mock"
  const defaults = provider === "mock" ? null : PROVIDER_DEFAULTS[provider]

  const visionDesired = pickProvider(
    env.AI_VISION_PROVIDER || (env.GEMINI_API_KEY ? "gemini" : env.OPENAI_API_KEY ? "openai" : provider),
    env
  )
  const visionKey = keyFor(visionDesired, env.AI_VISION_API_KEY, env)
  const visionProvider: AiProviderName =
    visionDesired === "gemini" || visionDesired === "openai"
      ? visionKey
        ? visionDesired
        : "mock"
      : "mock"
  const visionDefaults = visionProvider === "mock" ? null : PROVIDER_DEFAULTS[visionProvider]

  const embDesired = pickProvider(
    env.AI_EMBEDDING_PROVIDER || (env.OPENAI_API_KEY ? "openai" : env.GEMINI_API_KEY ? "gemini" : "mock"),
    env
  )
  const embKey = keyFor(embDesired, env.AI_EMBEDDING_API_KEY, env)
  const embeddingProvider: AiProviderName =
    (embDesired === "openai" || embDesired === "gemini") && embKey ? embDesired : "mock"
  const embDefaults = embeddingProvider === "mock" ? null : PROVIDER_DEFAULTS[embeddingProvider]

  return {
    provider,
    apiKey,
    baseUrl: (env.AI_BASE_URL || defaults?.baseUrl || "").replace(/\/+$/, ""),
    model: env.AI_MODEL || defaults?.model || "mock-deterministic",
    visionProvider,
    visionApiKey: visionKey,
    visionBaseUrl: (env.AI_VISION_BASE_URL || visionDefaults?.baseUrl || "").replace(/\/+$/, ""),
    visionModel: env.AI_VISION_MODEL || visionDefaults?.visionModel || "mock-vision",
    embeddingProvider,
    embeddingApiKey: embKey,
    embeddingBaseUrl: (env.AI_EMBEDDING_BASE_URL || embDefaults?.baseUrl || "").replace(/\/+$/, ""),
    embeddingModel: env.AI_EMBEDDING_MODEL || embDefaults?.embeddingModel || "local-hash-256",
    embeddingDim: Number(env.AI_EMBEDDING_DIM || (embeddingProvider === "mock" ? 256 : 768)),
  }
}

export type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool"
  content: string | ChatContentPart[] | null
  tool_call_id?: string
  name?: string
  tool_calls?: ToolCall[]
}

export interface ToolDefinition {
  type: "function"
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface ToolCall {
  id: string
  type: "function"
  function: { name: string; arguments: string }
}

export interface ChatResult {
  content: string
  toolCalls: ToolCall[]
  usage: { promptTokens: number; completionTokens: number; totalTokens: number }
  model: string
  provider: AiProviderName
  latencyMs: number
}

export async function chatCompletion(
  input: {
    messages: ChatMessage[]
    tools?: ToolDefinition[]
    temperature?: number
    maxTokens?: number
    jsonMode?: boolean
    useVision?: boolean
    timeoutMs?: number
  },
  config: AiConfig = resolveAiConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<ChatResult> {
  const started = Date.now()
  const activeProvider = input.useVision ? config.visionProvider : config.provider
  const activeKey = input.useVision ? config.visionApiKey : config.apiKey
  const activeBase = input.useVision ? config.visionBaseUrl : config.baseUrl
  const activeModel = input.useVision ? config.visionModel : config.model

  if (activeProvider === "mock" || !activeKey || !activeBase) {
    return {
      content: "",
      toolCalls: [],
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      model: activeModel,
      provider: "mock",
      latencyMs: Date.now() - started,
    }
  }

  const body: Record<string, unknown> = {
    model: activeModel,
    messages: input.messages,
    temperature: input.temperature ?? 0.2,
    max_tokens: input.maxTokens ?? 1200,
    ...(input.tools?.length ? { tools: input.tools, tool_choice: "auto" } : {}),
    ...(input.jsonMode ? { response_format: { type: "json_object" } } : {}),
  }

  const response = await fetchImpl(`${activeBase}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${activeKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(input.timeoutMs ?? 25_000),
  })

  if (!response.ok) {
    const text = await response.text().catch(() => "")
    throw new Error(`LLM request failed (${activeProvider} ${response.status}): ${text.slice(0, 200)}`)
  }

  const json = (await response.json()) as {
    choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[]
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
  }
  const msg = json.choices?.[0]?.message
  const usage = json.usage ?? {}
  return {
    content: typeof msg?.content === "string" ? msg.content : "",
    toolCalls: Array.isArray(msg?.tool_calls) ? msg.tool_calls : [],
    usage: {
      promptTokens: Number(usage.prompt_tokens ?? 0),
      completionTokens: Number(usage.completion_tokens ?? 0),
      totalTokens: Number(usage.total_tokens ?? 0),
    },
    model: activeModel,
    provider: activeProvider,
    latencyMs: Date.now() - started,
  }
}

/**
 * Deterministic hashed feature projection used when no cloud embedding API key
 * is configured (e.g. DeepSeek-only local runs or offline unit tests).
 * Supports both English word tokens and CJK character bigrams.
 */
export function localHashEmbedding(text: string, dim = 256): number[] {
  const vec = new Float64Array(dim)
  const norm = text.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").trim()
  const tokens: string[] = []
  for (const part of norm.split(/\s+/).filter(Boolean)) {
    tokens.push(part)
    // Add character bigrams for CJK & morphological recall
    if (part.length >= 2) {
      for (let i = 0; i < Math.min(part.length - 1, 24); i++) {
        tokens.push(part.slice(i, i + 2))
      }
    }
  }
  for (const tok of tokens) {
    let h = 2166136261
    for (let i = 0; i < tok.length; i++) {
      h ^= tok.charCodeAt(i)
      h = Math.imul(h, 16777619)
    }
    const idx = (h >>> 0) % dim
    const sign = (h & 1) === 0 ? 1 : -1
    vec[idx] += sign
  }
  let normSq = 0
  for (let i = 0; i < dim; i++) normSq += vec[i] * vec[i]
  const mag = Math.sqrt(normSq) || 1
  return Array.from(vec, (v) => Number((v / mag).toFixed(6)))
}

export async function embedTexts(
  texts: string[],
  config: AiConfig = resolveAiConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<{ vectors: number[][]; provider: AiProviderName; model: string }> {
  if (!texts.length) {
    return { vectors: [], provider: config.embeddingProvider, model: config.embeddingModel }
  }
  if (config.embeddingProvider === "mock" || !config.embeddingApiKey || !config.embeddingBaseUrl) {
    return {
      vectors: texts.map((t) => localHashEmbedding(t, config.embeddingDim)),
      provider: "mock",
      model: `local-hash-${config.embeddingDim}`,
    }
  }

  const body: Record<string, unknown> = {
    model: config.embeddingModel,
    input: texts.map((t) => t.slice(0, 8000)),
    ...(config.embeddingProvider === "openai" && config.embeddingModel.startsWith("text-embedding-3")
      ? { dimensions: config.embeddingDim }
      : {}),
  }

  const response = await fetchImpl(`${config.embeddingBaseUrl}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.embeddingApiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    // Fall back safely so RAG never hard-fails on transient embedding quota issues
    return {
      vectors: texts.map((t) => localHashEmbedding(t, config.embeddingDim)),
      provider: "mock",
      model: `fallback-hash-${config.embeddingDim}`,
    }
  }

  const json = (await response.json()) as { data?: { embedding: number[]; index: number }[] }
  const sorted = [...(json.data ?? [])].sort((a, b) => a.index - b.index)
  if (sorted.length !== texts.length) {
    return {
      vectors: texts.map((t) => localHashEmbedding(t, config.embeddingDim)),
      provider: "mock",
      model: `fallback-hash-${config.embeddingDim}`,
    }
  }
  return {
    vectors: sorted.map((d) => d.embedding),
    provider: config.embeddingProvider,
    model: config.embeddingModel,
  }
}
