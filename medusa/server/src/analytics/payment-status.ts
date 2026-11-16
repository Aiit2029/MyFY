import { decimal } from './index'
// Same priority/counting rules as Medusa 2.22.7 core-flows/order/utils/aggregate-status.
// That helper is private (not a package export); compare with Admin API in integration.
export function paymentStatus(order: {currency_code?:string;payment_collections?:{status:string;amount?:unknown;captured_amount?:unknown;refunded_amount?:unknown}[]}) {
 const counts:Record<string,number>=Object.fromEntries(['not_paid','awaiting','captured','partially_captured','partially_refunded','refunded','canceled','requires_action','authorized','partially_authorized'].map(s=>[s,0]))
 const digits=new Intl.NumberFormat('en',{style:'currency',currency:order.currency_code || 'USD'}).resolvedOptions().maximumFractionDigits!
 const epsilon=10n**BigInt(20-digits)
 const collections=order.payment_collections || []
 for(const p of collections){
  if(decimal(p.captured_amount)>0n || (p.amount!=null && decimal(p.amount)===0n)) counts.captured+=decimal(p.amount)-decimal(p.captured_amount)<=epsilon?1:0.5
  if(decimal(p.refunded_amount)>0n) counts.refunded+=decimal(p.amount)-decimal(p.refunded_amount)<=epsilon?1:0.5
  counts[p.status]=(counts[p.status] || 0)+1
 }
 const active=collections.length-counts.canceled
 if(counts.requires_action>0)return 'requires_action'
 if(counts.refunded>0)return counts.refunded===counts.captured?'refunded':'partially_refunded'
 if(counts.captured>0)return counts.captured===active?'captured':'partially_captured'
 if(counts.authorized>0)return counts.authorized===active?'authorized':'partially_authorized'
 if(counts.canceled>0 && counts.canceled===collections.length)return 'canceled'
 if(counts.awaiting>0)return 'awaiting'
 return 'not_paid'
}
