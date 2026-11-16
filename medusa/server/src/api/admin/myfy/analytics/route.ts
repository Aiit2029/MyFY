import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import { paymentStatus } from '../../../../analytics/payment-status'
import { aggregate, csv, filters, Order } from '../../../../analytics'

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader('Cache-Control','private, no-store')
  let f: ReturnType<typeof filters>
  try { f=filters(req.query as Record<string,unknown>,process.env.MYFY_ANALYTICS_TZ) } catch(e) {res.status(400).json({message:(e as Error).message});return}
  const query=req.scope.resolve(ContainerRegistrationKeys.QUERY)
  if(f.sales_channel_id) {
    const {data}=await query.graph({entity:'sales_channel',fields:['id'],filters:{id:f.sales_channel_id}})
    if(!data.length){res.status(400).json({message:'Unknown sales_channel_id'});return}
  }
  const orders:Order[]=[]
  for(let skip=0;;skip+=500) {
    const {data}=await query.graph({entity:'order',fields:['id','status','is_draft_order','currency_code','created_at','sales_channel_id','item_subtotal','discount_total','shipping_total','tax_total','total','raw_total','raw_item_subtotal','raw_discount_total','raw_shipping_total','raw_tax_total','items.raw_subtotal','items.id','items.quantity','items.subtotal','items.product_id','items.product_title','items.title','items.variant_id','items.variant_title','items.variant_sku','payment_collections.status','payment_collections.amount','payment_collections.captured_amount','payment_collections.refunded_amount'],filters:{created_at:{$gte:f.start,$lt:f.end},status:{$nin:['canceled','draft']},is_draft_order:false,...(f.sales_channel_id?{sales_channel_id:f.sales_channel_id}:{}),...(f.currency_code?{currency_code:f.currency_code}:{})},pagination:{skip,take:500,order:{id:'ASC'}}})
    for(const row of data) {
      const r = row as any
      for(const k of ['total','item_subtotal','discount_total','shipping_total','tax_total']) r[k]=r['raw_'+k]?.value ?? r[k]
      for(const item of r.items) item.subtotal=item.raw_subtotal?.value ?? item.subtotal
      orders.push({...r,created_at:new Date(r.created_at).toISOString(),payment_status:paymentStatus(r)} as Order)
    }
    if(data.length<500)break
  }
  const result=aggregate(orders,f)
  if(f.format==='csv'){res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Content-Disposition',`attachment; filename="analytics-${f.section}.csv"`);res.send(csv(result,f.section));return}
  res.json(result)
}
