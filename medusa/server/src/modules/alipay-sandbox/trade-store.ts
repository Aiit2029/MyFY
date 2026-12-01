import { randomBytes } from "node:crypto"
import { Pool, type PoolClient } from "pg"

export const providerId = "pp_alipay-sandbox_alipay-sandbox"
export const liveReference = (value: unknown): value is string => typeof value === "string" && /^live_[a-f0-9]{32}$/.test(value)
export interface SessionBinding { session_id: string; cart_id: string; channel_id: string; country_code: string; amount: string; currency_code: string }
export interface LiveTrade extends SessionBinding { out_trade_no: string; app_id: string; seller_id: string; cny_amount: string; exchange_rate: string; trade_no: string | null; order_id: string | null }
type Refund = { request_id: string; out_trade_no: string; amount: string; cny_amount: string; cumulative_cny: string; confirmed: boolean }

let pool: Pool | undefined
function db() {
  if (!process.env.DATABASE_URL || process.env.MYFY_DISABLE_PG_ALIPAY === "1") throw new Error("Alipay ledger unavailable")
  if (!pool) {
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 4000, idleTimeoutMillis: 10000, allowExitOnIdle: true })
    pool.on("error", () => console.error("Alipay database connection interrupted"))
  }
  return pool
}

export async function ledgerReady() {
  const { rows } = await db().query("SELECT to_regclass('myfy_alipay_live_trade') IS NOT NULL AND to_regclass('myfy_alipay_live_refund') IS NOT NULL AS ready")
  return rows[0].ready === true
}

async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await db().connect()
  try { await client.query("BEGIN"); const result = await work(client); await client.query("COMMIT"); return result }
  catch (error) { await client.query("ROLLBACK"); throw error }
  finally { client.release() }
}

export async function binding(sessionId: unknown, duringAuthorization = false): Promise<SessionBinding | null> {
  if (typeof sessionId !== "string" || !/^payses_[a-zA-Z0-9_-]{1,120}$/.test(sessionId)) return null
  const { rows } = await db().query(`SELECT ps.id AS session_id, c.id AS cart_id, c.sales_channel_id AS channel_id,
    addr.country_code, ps.amount::text, ps.currency_code
    FROM payment_session ps JOIN payment_collection pc ON pc.id=ps.payment_collection_id
    JOIN cart_payment_collection link ON link.payment_collection_id=pc.id AND link.deleted_at IS NULL
    JOIN cart c ON c.id=link.cart_id AND ($3::boolean OR c.completed_at IS NULL) AND c.deleted_at IS NULL
    JOIN sales_channel sc ON sc.id=c.sales_channel_id AND sc.deleted_at IS NULL AND NOT sc.is_disabled
    JOIN cart_address addr ON addr.id=c.shipping_address_id AND addr.deleted_at IS NULL
    WHERE ps.id=$1 AND ps.provider_id=$2 AND ps.deleted_at IS NULL AND pc.deleted_at IS NULL
      AND ps.amount=pc.amount AND pc.currency_code=ps.currency_code AND c.currency_code=ps.currency_code`, [sessionId,providerId,duringAuthorization])
  return rows.length === 1 ? rows[0] : null
}

export async function getTrade(reference: unknown): Promise<LiveTrade | null> {
  if (!liveReference(reference)) return null
  return (await db().query("SELECT * FROM myfy_alipay_live_trade WHERE out_trade_no=$1", [reference])).rows[0] ?? null
}

export async function quote(session: SessionBinding, app: string, seller: string, amount: string, rate: number): Promise<LiveTrade> {
  return transaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [session.cart_id])
    const previous = await client.query("SELECT * FROM myfy_alipay_live_trade WHERE cart_id=$1 AND trade_no IS NOT NULL FOR UPDATE", [session.cart_id])
    if (previous.rows.length) throw new Error("This cart has a received payment. Confirm its order before paying again.")
    const result = await client.query(`INSERT INTO myfy_alipay_live_trade (out_trade_no,session_id,cart_id,channel_id,country_code,app_id,seller_id,amount,currency_code,cny_amount,exchange_rate)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT (cart_id,channel_id,country_code,app_id,seller_id,amount,currency_code) DO UPDATE SET session_id=EXCLUDED.session_id
      WHERE myfy_alipay_live_trade.trade_no IS NULL RETURNING *`, [`live_${randomBytes(16).toString("hex")}`,session.session_id,session.cart_id,session.channel_id,session.country_code,app,seller,session.amount,session.currency_code,amount,rate])
    if (result.rows.length !== 1) throw new Error("Payment reference no longer available")
    return result.rows[0] as LiveTrade
  })
}

export async function recordPaid(row: LiveTrade, tradeNo: string): Promise<LiveTrade> {
  const result = await db().query(`UPDATE myfy_alipay_live_trade SET trade_no=$2,paid_at=COALESCE(paid_at,now())
    WHERE out_trade_no=$1 AND (trade_no IS NULL OR trade_no=$2) AND app_id=$3 AND seller_id=$4 AND cny_amount=$5 RETURNING *`, [row.out_trade_no,tradeNo,row.app_id,row.seller_id,row.cny_amount])
  if (result.rows.length !== 1) throw new Error("Payment confirmation conflict")
  return result.rows[0]
}

export async function settledOrder(row: LiveTrade): Promise<{ id:string; email:string } | null> {
  if (!row.trade_no) return null
  const result = await db().query(`SELECT o.id,o.email FROM "order" o
    JOIN order_cart oc ON oc.order_id=o.id AND oc.deleted_at IS NULL
    JOIN order_payment_collection opc ON opc.order_id=o.id AND opc.deleted_at IS NULL
    JOIN payment p ON p.payment_collection_id=opc.payment_collection_id AND p.deleted_at IS NULL
    WHERE oc.cart_id=$1 AND p.payment_session_id=$2 AND p.provider_id=$3 AND p.data->>'out_trade_no'=$4 AND p.data->>'trade_no'=$5
      AND p.captured_at IS NOT NULL AND p.amount=$6 AND p.currency_code=$7 AND o.deleted_at IS NULL`, [row.cart_id,row.session_id,providerId,row.out_trade_no,row.trade_no,row.amount,row.currency_code])
  if (result.rows.length !== 1) return null
  const order = result.rows[0]
  if (row.order_id !== order.id) {
    const updated = await db().query("UPDATE myfy_alipay_live_trade SET order_id=$2 WHERE out_trade_no=$1 AND (order_id IS NULL OR order_id=$2)", [row.out_trade_no,order.id])
    if (updated.rowCount !== 1) throw new Error("Order link conflict")
  }
  return order
}

export async function reserveRefund(row: LiveTrade, request: string, amount: number): Promise<Refund> {
  return transaction(async client => {
    await client.query("SELECT out_trade_no FROM myfy_alipay_live_trade WHERE out_trade_no=$1 AND trade_no IS NOT NULL FOR UPDATE", [row.out_trade_no])
    const prior = (await client.query("SELECT * FROM myfy_alipay_live_refund WHERE request_id=$1", [request])).rows[0]
    if (prior) {
      if (prior.out_trade_no !== row.out_trade_no || Number(prior.amount) !== amount) throw new Error("Conflicting refund request")
      return prior
    }
    const allocated = await client.query(`WITH prior AS (SELECT COALESCE(SUM(amount),0) AS source,COALESCE(SUM(cny_amount),0) AS cny,COUNT(*) FILTER (WHERE NOT confirmed) AS pending FROM myfy_alipay_live_refund WHERE out_trade_no=$1),
      parts AS (SELECT *, CASE WHEN source+$3::numeric=$4::numeric THEN $5::numeric ELSE ROUND((source+$3::numeric)*$6::numeric,2) END AS target FROM prior)
      INSERT INTO myfy_alipay_live_refund (out_trade_no,request_id,amount,cny_amount,cumulative_cny)
      SELECT $1,$2,$3,target-cny,target FROM parts WHERE pending=0 AND source+$3::numeric<=$4::numeric AND target>cny AND target<=$5::numeric RETURNING *`, [row.out_trade_no,request,amount,row.amount,row.cny_amount,row.exchange_rate])
    if (allocated.rows.length !== 1) throw new Error("Refund amount or pending refund requires reconciliation")
    return allocated.rows[0]
  })
}

export async function confirmRefund(request: string) {
  await db().query("UPDATE myfy_alipay_live_refund SET confirmed=true WHERE request_id=$1", [request])
}
