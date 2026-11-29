export interface AlipayTradeRecord {
  out_trade_no: string
  cart_id: string | null
  country_code: string | null
  trade_no: string | null
  trade_status: string
  cny_amount: string
  original_amount: number
  currency_code: string
  exchange_rate: number
  order_id: string | null
  order_email: string | null
  verified_source: string | null
  updated_at: string
}

const memoryTrades = new Map<string, AlipayTradeRecord>()
const processedNotifies = new Set<string>()
let tableReady = false

async function getPgPool(): Promise<{ query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> } | null> {
  if (!process.env.DATABASE_URL || process.env.MYFY_DISABLE_PG_ALIPAY === "1") return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg") as { Pool: new (cfg: { connectionString: string; max?: number }) => any }
    const g = globalThis as { __myfyAlipayPgPool?: any }
    if (!g.__myfyAlipayPgPool) {
      g.__myfyAlipayPgPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
    }
    if (!tableReady) {
      await g.__myfyAlipayPgPool.query(`
        CREATE TABLE IF NOT EXISTS myfy_alipay_trades (
          out_trade_no TEXT PRIMARY KEY,
          cart_id TEXT,
          country_code TEXT,
          trade_no TEXT,
          trade_status TEXT NOT NULL DEFAULT 'WAIT_BUYER_PAY',
          cny_amount TEXT NOT NULL DEFAULT '0.00',
          original_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
          currency_code TEXT NOT NULL DEFAULT 'usd',
          exchange_rate DOUBLE PRECISION NOT NULL DEFAULT 1,
          order_id TEXT,
          order_email TEXT,
          verified_source TEXT,
          raw_notify JSONB,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_myfy_alipay_trades_cart ON myfy_alipay_trades (cart_id);
        CREATE TABLE IF NOT EXISTS myfy_alipay_notify_log (
          idempotency_key TEXT PRIMARY KEY,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `)
      tableReady = true
    }
    return g.__myfyAlipayPgPool
  } catch {
    return null
  }
}

export async function upsertAlipayTrade(
  input: Partial<AlipayTradeRecord> & { out_trade_no: string }
): Promise<AlipayTradeRecord> {
  const existing = await getAlipayTrade(input.out_trade_no)
  const merged: AlipayTradeRecord = {
    out_trade_no: input.out_trade_no,
    cart_id: input.cart_id ?? existing?.cart_id ?? null,
    country_code: input.country_code ?? existing?.country_code ?? null,
    trade_no: input.trade_no ?? existing?.trade_no ?? null,
    trade_status: input.trade_status ?? existing?.trade_status ?? "WAIT_BUYER_PAY",
    cny_amount: input.cny_amount ?? existing?.cny_amount ?? "0.00",
    original_amount: input.original_amount ?? existing?.original_amount ?? 0,
    currency_code: input.currency_code ?? existing?.currency_code ?? "usd",
    exchange_rate: input.exchange_rate ?? existing?.exchange_rate ?? 1,
    order_id: input.order_id ?? existing?.order_id ?? null,
    order_email: input.order_email ?? existing?.order_email ?? null,
    verified_source: input.verified_source ?? existing?.verified_source ?? null,
    updated_at: new Date().toISOString(),
  }

  memoryTrades.set(merged.out_trade_no, merged)
  const pool = await getPgPool()
  if (pool) {
    await pool.query(
      `INSERT INTO myfy_alipay_trades
        (out_trade_no, cart_id, country_code, trade_no, trade_status, cny_amount, original_amount, currency_code, exchange_rate, order_id, order_email, verified_source, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
       ON CONFLICT (out_trade_no) DO UPDATE SET
        cart_id = COALESCE(EXCLUDED.cart_id, myfy_alipay_trades.cart_id),
        country_code = COALESCE(EXCLUDED.country_code, myfy_alipay_trades.country_code),
        trade_no = COALESCE(EXCLUDED.trade_no, myfy_alipay_trades.trade_no),
        trade_status = EXCLUDED.trade_status,
        cny_amount = EXCLUDED.cny_amount,
        original_amount = EXCLUDED.original_amount,
        currency_code = EXCLUDED.currency_code,
        exchange_rate = EXCLUDED.exchange_rate,
        order_id = COALESCE(EXCLUDED.order_id, myfy_alipay_trades.order_id),
        order_email = COALESCE(EXCLUDED.order_email, myfy_alipay_trades.order_email),
        verified_source = COALESCE(EXCLUDED.verified_source, myfy_alipay_trades.verified_source),
        updated_at = NOW()`,
      [
        merged.out_trade_no,
        merged.cart_id,
        merged.country_code,
        merged.trade_no,
        merged.trade_status,
        merged.cny_amount,
        merged.original_amount,
        merged.currency_code,
        merged.exchange_rate,
        merged.order_id,
        merged.order_email,
        merged.verified_source,
      ]
    )
  }
  return merged
}

export async function getAlipayTrade(outTradeNo: string): Promise<AlipayTradeRecord | null> {
  if (!outTradeNo) return null
  const pool = await getPgPool()
  if (pool) {
    const { rows } = await pool.query(
      `SELECT out_trade_no, cart_id, country_code, trade_no, trade_status, cny_amount, original_amount, currency_code, exchange_rate, order_id, order_email, verified_source, updated_at
       FROM myfy_alipay_trades WHERE out_trade_no = $1`,
      [outTradeNo]
    )
    if (rows[0]) {
      const r = rows[0]
      const rec: AlipayTradeRecord = {
        out_trade_no: r.out_trade_no,
        cart_id: r.cart_id ?? null,
        country_code: r.country_code ?? null,
        trade_no: r.trade_no ?? null,
        trade_status: r.trade_status,
        cny_amount: String(r.cny_amount ?? "0.00"),
        original_amount: Number(r.original_amount ?? 0),
        currency_code: r.currency_code ?? "usd",
        exchange_rate: Number(r.exchange_rate ?? 1),
        order_id: r.order_id ?? null,
        order_email: r.order_email ?? null,
        verified_source: r.verified_source ?? null,
        updated_at: new Date(r.updated_at).toISOString(),
      }
      memoryTrades.set(outTradeNo, rec)
      return rec
    }
  }
  return memoryTrades.get(outTradeNo) ?? null
}

export async function recordAlipayNotifyIdempotency(key: string): Promise<boolean> {
  if (processedNotifies.has(key)) return false
  const pool = await getPgPool()
  if (pool) {
    const { rows } = await pool.query(
      `INSERT INTO myfy_alipay_notify_log (idempotency_key) VALUES ($1) ON CONFLICT (idempotency_key) DO NOTHING RETURNING idempotency_key`,
      [key]
    )
    if (!rows.length) {
      processedNotifies.add(key)
      return false
    }
  }
  if (processedNotifies.size >= 4000) {
    const oldest = processedNotifies.values().next().value
    if (oldest) processedNotifies.delete(oldest)
  }
  processedNotifies.add(key)
  return true
}

export function isAlipayTradePaid(status?: string | null): boolean {
  return status === "TRADE_SUCCESS" || status === "TRADE_FINISHED"
}
