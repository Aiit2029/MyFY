import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {execFileSync} from 'node:child_process'
const env=parseEnv(readFileSync(new URL('../.env',import.meta.url),'utf8'))
const db=new URL(env.DATABASE_URL);assert.equal(db.hostname,'127.0.0.1');assert.equal(db.port,'55432');assert.equal(db.pathname,'/myfy')
const base='http://localhost:9000'
const sql=q=>execFileSync('/usr/lib/postgresql/17/bin/psql',[env.DATABASE_URL,'-At','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8'}).trim()
let token
async function api(path,body,expected=200,key){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(key?{'x-publishable-api-key':key}:token?{authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,expected,`${path}: HTTP ${r.status}`);return r.json()}
assert.equal((await fetch(base+'/admin/myfy/analytics')).status,401)
;({token}=await api('/auth/user/emailpass',{email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD}))
await api('/admin/myfy/analytics?tz=not-a-zone',undefined,400)
await api('/admin/myfy/analytics?sales_channel_id=missing',undefined,400)
const channels=(await api('/admin/sales-channels?limit=100')).sales_channels
// Optional, explicit setup: adds 3 TEST orders per run (B/USD, B/EUR, canceled B/USD).
if(process.argv.includes('--seed'))for(const [currency,cancel] of [['usd',false],['eur',false],['usd',true]]){
 const key=sql("SELECT token FROM api_key WHERE title='TEST Shop B' AND revoked_at IS NULL")
 const store=(p,b)=>api('/store'+p,b,200,key)
 const region=(await store('/regions')).regions.find(r=>r.name===(currency==='usd'?'TEST US':'TEST EU'));assert.ok(region)
 const product=(await store(`/products?handle=test-shared&region_id=${region.id}&fields=*variants.calculated_price`)).products[0]
 const variant=product.variants.find(v=>v.title==='TEST Large')
 const address={first_name:'TEST',last_name:'Analytics',address_1:'123 Test Street',city:currency==='usd'?'New York':'Berlin',country_code:currency==='usd'?'us':'de',postal_code:currency==='usd'?'10001':'10115',province:currency==='usd'?'NY':'BE'}
 const {cart}=await store('/carts',{region_id:region.id,email:'test-analytics@example.com',items:[{variant_id:variant.id,quantity:1}],shipping_address:address,billing_address:address,metadata:{test_task:'task-06-analytics'}})
 const options=(await store(`/shipping-options?cart_id=${cart.id}`)).shipping_options
 const option=options.find(o=>o.name.includes(currency==='usd'?'TEST US':'TEST EU'));assert.ok(option)
 await store(`/carts/${cart.id}/shipping-methods`,{option_id:option.id})
 const {payment_collection}=await store('/payment-collections',{cart_id:cart.id})
 await store(`/payment-collections/${payment_collection.id}/payment-sessions`,{provider_id:'pp_system_default'})
 const result=await store(`/carts/${cart.id}/complete`,{});assert.equal(result.type,'order')
 if(cancel)await api(`/admin/orders/${result.order.id}/cancel`,{})
 console.log(`Created TEST Shop B ${currency.toUpperCase()} order${cancel?' (canceled)':''}`)
}
for(const name of ['All shops','TEST Shop A','TEST Shop B']){
 const channel=name==='All shops'?'':channels.find(c=>c.name===name)?.id;assert.notEqual(channel,undefined)
 const params=new URLSearchParams({from:'2026-11-01',to:'2026-11-30',tz:'Asia/Shanghai',...(channel?{sales_channel_id:channel}:{})})
 const actual=await api('/admin/myfy/analytics?'+params)
 // Local zero-tax TEST fixtures only. Independent numeric SQL: current order versions,
 // line prices/quantities, adjustment amounts, shipping relations, persisted summary total.
 assert.match(channel,/^[a-zA-Z0-9_]*$/)
 const where=`o.created_at >= '2026-10-31T16:00:00Z' AND o.created_at < '2026-11-30T16:00:00Z' AND o.status NOT IN ('canceled','draft') AND NOT o.is_draft_order AND o.deleted_at IS NULL ${channel?`AND o.sales_channel_id='${channel}'`:''}`
 const rows=JSON.parse(sql(`WITH eligible AS (SELECT * FROM "order" o WHERE ${where}), per_order AS (
 SELECT o.currency_code,
 (SELECT coalesce(sum(i.quantity),0) FROM order_item i WHERE i.order_id=o.id AND i.version=o.version AND i.deleted_at IS NULL) units_sold,
 (SELECT coalesce(sum(i.quantity*coalesce(i.unit_price,l.unit_price)),0) FROM order_item i JOIN order_line_item l ON l.id=i.item_id WHERE i.order_id=o.id AND i.version=o.version AND i.deleted_at IS NULL) gross_item_revenue,
 (SELECT coalesce(sum(a.amount),0) FROM order_item i JOIN order_line_item_adjustment a ON a.item_id=i.item_id AND a.deleted_at IS NULL WHERE i.order_id=o.id AND i.version=o.version AND i.deleted_at IS NULL) discount_total,
 (SELECT coalesce(sum(s.amount),0) FROM order_shipping os JOIN order_shipping_method s ON s.id=os.shipping_method_id AND s.deleted_at IS NULL WHERE os.order_id=o.id AND os.version=o.version AND os.deleted_at IS NULL) shipping_total,
 (SELECT (s.totals->>'current_order_total')::numeric FROM order_summary s WHERE s.order_id=o.id AND s.version=o.version AND s.deleted_at IS NULL ORDER BY s.created_at DESC LIMIT 1) net_total
 FROM eligible o), totals AS (SELECT currency_code,count(*)::int order_count,sum(units_sold) units_sold,sum(gross_item_revenue) gross_item_revenue,sum(discount_total) discount_total,sum(shipping_total) shipping_total,sum(net_total) net_total FROM per_order GROUP BY currency_code) SELECT coalesce(json_agg(totals ORDER BY currency_code),'[]') FROM totals`))
 assert.equal(actual.currencies.length,rows.length)
 for(const row of rows){const g=actual.currencies.find(g=>g.currency_code===row.currency_code);assert.ok(g);assert.equal(g.summary.tax_total,0,'SQL fixture oracle requires zero tax');for(const [k,v]of Object.entries(row))if(k!=='currency_code')assert.equal(g.summary[k],Number(v),`${name} ${row.currency_code} ${k}`);console.log(`${name} | ${row.currency_code} | orders=${row.order_count} units=${row.units_sold} gross=${row.gross_item_revenue} discount=${row.discount_total} shipping=${row.shipping_total} total=${row.net_total} | API=SQL`)}
 // Independent native Admin endpoint also checks payment-status mapping.
 const orders=[];for(let offset=0;;offset+=100){const p=new URLSearchParams({limit:'100',offset:String(offset),fields:'id,status,created_at,currency_code,sales_channel_id,total',...(channel?{'sales_channel_id[]':channel}:{})});const d=await api('/admin/orders?'+p);orders.push(...d.orders);if(orders.length>=d.count)break}
 for(const g of actual.currencies){const expected={};for(const o of orders)if(o.currency_code===g.currency_code && !['draft','canceled'].includes(o.status) && o.created_at>=actual.filters.start && o.created_at<actual.filters.end)expected[o.payment_status]=(expected[o.payment_status]||0)+1;assert.deepEqual(Object.fromEntries(Object.entries(g.payment_status).map(([k,v])=>[k,v.order_count])),expected)}
 const exportResponse=await fetch(base+'/admin/myfy/analytics?'+params+'&format=csv&section=top',{headers:{authorization:`Bearer ${token}`}});assert.equal(exportResponse.status,200);assert.match(exportResponse.headers.get('content-type'),/text\/csv/);assert.ok((await exportResponse.text()).startsWith('"currency_code","product_title"'))
}
console.log('Anonymous 401; invalid timezone/channel 400; Admin payment statuses and CSV headers OK')
