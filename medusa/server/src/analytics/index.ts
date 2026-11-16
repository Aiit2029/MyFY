// Framework-free. Decimal arithmetic uses a fixed 20-place BigInt accumulator;
// amounts stay in major units, rounding occurs only when formatting output.
const SCALE = 10n ** 20n
export function decimal(value: unknown): bigint {
  const s = String(value && typeof value === 'object' && 'value' in value ? (value as {value:unknown}).value : value ?? 0)
  const m = /^(-?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(s)
  if (!m) throw Error('Invalid monetary value')
  const digits = BigInt(m[2] + (m[3] || '')) * (m[1] ? -1n : 1n)
  const power = 20 + Number(m[4] || 0) - (m[3]?.length || 0)
  if (power < 0) throw Error('Monetary precision exceeds 20 places')
  return digits * 10n ** BigInt(power)
}
export const amount = (n: bigint) => { const sign=n<0n?'-':''; const v=n<0n?-n:n; return Number(`${sign}${v/SCALE}.${String(v%SCALE).padStart(20,'0')}`) }
export function localDate(date: Date | string, tz: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(date))
  return ['year','month','day'].map(k => parts.find(p => p.type === k)!.value).join('-')
}
const nextDay = (s: string, n = 1) => new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000).toISOString().slice(0,10)
// First instant whose local date is >= target. Handles 23/25-hour days and
// midnight transitions, including skipped civil dates, without assuming offsets.
export function dayBoundary(day: string, tz: string) {
  const center = Date.parse(day + 'T00:00:00Z')
  let lo = center - 2 * 86400000, hi = center + 2 * 86400000
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (localDate(new Date(mid), tz) < day) lo = mid + 1; else hi = mid }
  return new Date(lo).toISOString()
}
export function filters(input: Record<string, unknown>, defaultTz = 'Asia/Shanghai', now = new Date()) {
  const str = (key: string, fallback = '') => { if (input[key] === undefined) return fallback; if (typeof input[key] !== 'string') throw Error(`Invalid ${key}`); return input[key] as string }
  const tz = str('tz', defaultTz)
  if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)*$/.test(tz)) throw Error('Invalid IANA time zone')
  try { new Intl.DateTimeFormat('en', {timeZone:tz}).format(now) } catch { throw Error('Invalid IANA time zone') }
  const to = str('to', localDate(now, tz)), from = str('from', nextDay(to, -29))
  for (const day of [from,to]) if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || nextDay(day,0) !== day) throw Error('Invalid date')
  const days: string[] = []
  if (from > to) throw Error('from must not exceed to')
  for (let day = from; day <= to; day = nextDay(day)) { days.push(day); if (days.length > 366) throw Error('Maximum range is 366 days') }
  const currency_code = str('currency_code').toLowerCase(), sales_channel_id = str('sales_channel_id')
  if (currency_code && !/^[a-z]{3}$/.test(currency_code)) throw Error('Invalid currency_code')
  const top = str('top', '10'); if (!/^\d+$/.test(top) || +top < 1 || +top > 50) throw Error('top must be 1–50')
  const format = str('format','json'), section = str('section','summary')
  if (!['json','csv'].includes(format) || !['summary','top'].includes(section)) throw Error('Invalid export format/section')
  return {from,to,tz,days,start:dayBoundary(from,tz),end:dayBoundary(nextDay(to),tz),currency_code,sales_channel_id,top:+top,format,section}
}
export const definition = 'Headline metrics include all non-canceled, non-draft, non-deleted orders created in the selected local dates, including unpaid orders. Captured: captured / partially_captured / partially_refunded / refunded. Authorized/uncaptured: authorized / partially_authorized; all other statuses are separate. Payment status follows Medusa 2.22.7 getLastPaymentStatus. Gross item revenue is item_subtotal before discounts, excluding shipping and tax; discount_total is Medusa order discount; shipping_total is after shipping discounts and includes shipping tax; net total is computed order total. Units are current item quantities. Refunds/returns not deducted. Currencies are never combined. Amounts are major units; AOV = net total / order count.'
export type Order = {id:string;currency_code:string;created_at:string;status:string;is_draft_order?:boolean;deleted_at?:unknown;sales_channel_id?:string;payment_status:string;item_subtotal:unknown;discount_total:unknown;shipping_total:unknown;tax_total:unknown;total:unknown;items:{id:string;product_id?:string;variant_id?:string;product_title?:string;title?:string;variant_title?:string;variant_sku?:string;quantity:number;subtotal:unknown}[]}
const fields = ['gross_item_revenue','discount_total','shipping_total','tax_total','net_total'] as const
const sources = ['item_subtotal','discount_total','shipping_total','tax_total','total'] as const
function metrics() { return {order_count:0,units_sold:0,...Object.fromEntries(fields.map(f=>[f,0n]))} as {order_count:number;units_sold:number} & Record<typeof fields[number],bigint> }
function output(m: ReturnType<typeof metrics>) {return {...m,...Object.fromEntries(fields.map(f=>[f,amount(m[f])])),average_order_value:m.order_count ? amount(m.net_total)/m.order_count : 0} as unknown as Record<string,number>}
export function aggregate(orders: Order[], f: ReturnType<typeof filters>) {
  const groups = new Map<string, {summary:ReturnType<typeof metrics>;statuses:Map<string,ReturnType<typeof metrics>>;days:Map<string,{order_count:number;net:bigint;units:number}>;products:Map<string,any>;variants:Map<string,any>}>()
  if (f.currency_code) groups.set(f.currency_code, fresh())
  function fresh() {return {summary:metrics(),statuses:new Map(),days:new Map(f.days.map(d=>[d,{order_count:0,net:0n,units:0}])),products:new Map(),variants:new Map()}}
  for (const o of orders) {
    if (o.status==='canceled' || o.status==='draft' || o.is_draft_order || o.deleted_at || o.created_at < f.start || o.created_at >= f.end || (f.sales_channel_id && o.sales_channel_id!==f.sales_channel_id) || (f.currency_code && o.currency_code!==f.currency_code)) continue
    if (!groups.has(o.currency_code)) groups.set(o.currency_code,fresh())
    const g=groups.get(o.currency_code)!, units=o.items.reduce((n,i)=>n+Number(i.quantity),0)
    if (!g.statuses.has(o.payment_status)) g.statuses.set(o.payment_status,metrics())
    for (const m of [g.summary,g.statuses.get(o.payment_status)!]) {m.order_count++;m.units_sold+=units;fields.forEach((field,i)=>m[field]+=decimal(o[sources[i]]))}
    const day=g.days.get(localDate(o.created_at,f.tz))!;day.order_count++;day.net+=decimal(o.total);day.units+=units
    for (const item of o.items) for (const [map,id] of [[g.products,item.product_id || item.id],[g.variants,item.variant_id || item.id]] as const) {
      const row=map.get(id) || {id,product_title:item.product_title || item.title || '',variant_title:map===g.variants?item.variant_title || '':'',sku:map===g.variants?item.variant_sku || '':'',units:0,revenue:0n,currency_code:o.currency_code}
      row.units+=Number(item.quantity);row.revenue+=decimal(item.subtotal);map.set(id,row)
    }
  }
  return {definition,filters:f,currencies:[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([currency_code,g])=>{
    const top=(map:Map<string,any>,sort:string)=>[...map.values()].sort((a,b)=>a[sort]===b[sort]?a.id.localeCompare(b.id):a[sort]>b[sort]?-1:1).slice(0,f.top).map(r=>({...r,revenue:amount(r.revenue)}))
    const breakdown=Object.fromEntries([...g.statuses].map(([status,m])=>[status,output(m)]))
    const group=(statuses:string[])=>{const m=metrics();for(const s of statuses){const v=g.statuses.get(s);if(v){m.order_count+=v.order_count;m.units_sold+=v.units_sold;for(const k of fields)m[k]+=v[k]}}return output(m)}
    return {currency_code,summary:output(g.summary),payment_status:breakdown,captured:group(['captured','partially_captured','partially_refunded','refunded']),authorized_uncaptured:group(['authorized','partially_authorized']),daily:[...g.days].map(([date,d])=>({date,order_count:d.order_count,net_total:amount(d.net),units:d.units})),top_products:{by_units:top(g.products,'units'),by_revenue:top(g.products,'revenue')},top_variants:{by_units:top(g.variants,'units'),by_revenue:top(g.variants,'revenue')}}
  })}
}
export function csv(result: ReturnType<typeof aggregate>, section: string) {
 const rows:unknown[][] = section==='summary' ? [['currency_code','order_count','units_sold',...fields,'average_order_value'],...result.currencies.map(g=>[g.currency_code,g.summary.order_count,g.summary.units_sold,...fields.map(k=>g.summary[k]),g.summary.average_order_value])] : [['currency_code','product_title','variant_title','sku','units','revenue'],...result.currencies.flatMap(g=>g.top_variants.by_revenue.map(r=>[g.currency_code,r.product_title,r.variant_title,r.sku,r.units,r.revenue]))]
 return rows.map(row=>row.map(v=>{let s=String(v??'');if (/^[=+@\-\t\r]/.test(s) && typeof v==='string') s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}).join(',')).join('\r\n')+'\r\n'
}
