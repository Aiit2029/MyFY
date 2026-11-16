import {test} from 'node:test'
import assert from 'node:assert/strict'
import {aggregate,filters,dayBoundary,csv,Order,decimal,amount} from './index'
import {paymentStatus} from './payment-status'
const f=filters({from:'2026-11-16',to:'2026-11-18'})
const order=(patch:Partial<Order>={}):Order=>({id:'TEST',currency_code:'usd',created_at:'2026-11-16T16:30:00.000Z',status:'pending',payment_status:'authorized',item_subtotal:25,discount_total:2.5,shipping_total:5,tax_total:0,total:27.5,items:[{id:'i',product_id:'p',variant_id:'v',product_title:'TEST',variant_title:'Large',variant_sku:'TEST',quantity:1,subtotal:25}],...patch})
test('currency isolation, discount math, exclusions and status breakdown',()=>{
 const r=aggregate([order(),order({payment_status:'captured'}),order({currency_code:'eur',total:19}),order({status:'canceled'}),order({is_draft_order:true}),order({status:'draft'}),order({deleted_at:'2026'})],f)
 assert.equal(r.currencies.length,2)
 const usd=r.currencies.find(g=>g.currency_code==='usd')!
 assert.equal(usd.summary.net_total,55);assert.equal(usd.summary.gross_item_revenue,50);assert.equal(usd.summary.discount_total,5);assert.equal(usd.summary.shipping_total,10);assert.equal(usd.summary.average_order_value,27.5)
 assert.equal(usd.captured.order_count,1);assert.equal(usd.authorized_uncaptured.order_count,1)
 assert.equal(r.currencies[0].summary.net_total,19)
})
test('local dates and zero-filled trend',()=>{
 const g=aggregate([order(),order({created_at:'2026-11-16T15:59:59.000Z'})],f).currencies[0]
 assert.deepEqual(g.daily.map(d=>[d.date,d.order_count]),[['2026-11-16',1],['2026-11-17',1],['2026-11-18',0]])
 assert.equal(f.start,'2026-11-15T16:00:00.000Z')
 assert.equal(dayBoundary('2026-03-08','America/New_York'),'2026-03-08T05:00:00.000Z')
 assert.equal(dayBoundary('2026-03-09','America/New_York'),'2026-03-09T04:00:00.000Z')
 assert.equal(dayBoundary('2026-11-02','America/New_York'),'2026-11-02T05:00:00.000Z')
})
test('validation and default local 30 days',()=>{
 for(const q of [{tz:'bad/zone'},{tz:'+08:00'},{from:'2026-02-30'},{from:'2025-01-01',to:'2026-11-17'},{top:'51'},{top:'0'},{from:['2026-11-17']},{currency_code:'not-money'},{from:'2026-11-18',to:'2026-11-17'}])assert.throws(()=>filters(q))
 assert.equal(filters({},undefined,new Date('2026-11-16T16:30Z')).to,'2026-11-17')
 assert.equal(filters({}).days.length,30)
})
test('top ordering and cap, CSV quotes/newlines/formulas',()=>{
 const items=Array.from({length:55},(_,i)=>({id:`i${i}`,variant_id:`v${i}`,product_id:`p${i}`,product_title:i===54?'=TEST,"title"\nline':'TEST',quantity:i+1,subtotal:i+1}))
 const r=aggregate([order({items})],filters({from:f.from,to:f.to,top:'50'}))
 assert.equal(r.currencies[0].top_variants.by_units.length,50)
 assert.equal(r.currencies[0].top_products.by_revenue[0].units,55)
 assert.match(csv(r,'top'),/"'=TEST,""title""\nline"/)
 assert.match(csv(r,'summary'),/"currency_code","order_count"/)
})
test('decimal sum avoids floating drift and preserves fractional amounts',()=>{
 assert.equal(amount(decimal('0.1')+decimal('0.2')),0.3)
 assert.equal(amount(decimal(5)*23n),115)
 assert.equal(amount(decimal('1.234567890123')),1.234567890123)
})
test('Medusa payment priority includes partial capture and refunds',()=>{
 const p=(status:string,captured_amount=0,refunded_amount=0)=>({status,amount:30,captured_amount,refunded_amount})
 for(const [collections,status] of [[[],'not_paid'],[[p('authorized')],'authorized'],[[p('authorized'),p('awaiting')],'partially_authorized'],[[p('completed',10)],'partially_captured'],[[p('completed',30)],'captured'],[[p('completed',30,10)],'partially_refunded'],[[p('completed',30,30)],'refunded'],[[p('requires_action',30)],'requires_action']] as const)assert.equal(paymentStatus({currency_code:'usd',payment_collections:[...collections]}),status)
})
