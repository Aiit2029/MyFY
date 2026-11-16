import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {createHash} from 'node:crypto'
const env=parseEnv(readFileSync(new URL('../../server/.env',import.meta.url),'utf8'))
const db=new URL(env.DATABASE_URL);assert.equal(db.hostname,'127.0.0.1');assert.equal(db.port,'55432');assert.equal(db.pathname,'/myfy')
function curl(path,cookie){const out=execFileSync('curl',['--silent','--show-error','--max-time','60','--user-agent','Mozilla/5.0',...(cookie?['--cookie',cookie]:[]),'-w','\n%{http_code}',`http://localhost:8000${path}`],{encoding:'utf8',maxBuffer:8*1024*1024});const at=out.lastIndexOf('\n');return {status:+out.slice(at+1),body:out.slice(0,at)}}
for(const prefix of ['/us',''])for(const suffix of ['/confirmed','/transfer/test','/transfer/test/accept','/transfer/test/decline']){const path=prefix+'/order/order_x'+suffix;assert.equal(curl(path).status,404,path);console.log(`curl ${path} -> 404`)}
const key=execFileSync('/usr/lib/postgresql/17/bin/psql',[env.DATABASE_URL,'-At','-c',"SELECT token FROM api_key WHERE title='TEST Shop A' AND revoked_at IS NULL"],{encoding:'utf8'}).trim()
const headers={'content-type':'application/json','x-publishable-api-key':key}
const regions=await fetch('http://localhost:9000/store/regions',{headers}).then(r=>r.json())
const region=regions.regions.find(r=>r.name==='TEST US')
const products=await fetch(`http://localhost:9000/store/products?handle=test-shop-a-only&region_id=${region.id}`,{headers}).then(r=>r.json())
const response=await fetch('http://localhost:9000/store/carts',{method:'POST',headers,body:JSON.stringify({region_id:region.id,items:[{variant_id:products.products[0].variants[0].id,quantity:1}]})});assert.equal(response.status,200)
const {cart}=await response.json()
const cookie=`_medusa_cart_${createHash('sha256').update(key).digest('hex').slice(0,16)}=${cart.id}`
for(const path of ['/checkout','/us/checkout'])for(const cartCookie of [undefined,cookie]){const r=curl(path,cartCookie);assert.equal(r.status,200);const tags=[...r.body.matchAll(/<meta\b[^>]*name="robots"[^>]*>/g)].map(m=>m[0]);assert.equal(tags.length,1);assert.match(tags[0],/content="noindex, nofollow"/);console.log(`curl ${path} ${cartCookie?'with TEST cart':'without cart'} -> 200; robots=noindex, nofollow`)}
