const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { createRequire } = require('node:module')
const { generateKeyPairSync, randomBytes, sign } = require('node:crypto')
const net = require('node:net')
const server = path.resolve(__dirname, '../server'), local = createRequire(path.join(server,'package.json'))
const { Client } = local('pg'), cli = path.join(server,'node_modules/@medusajs/cli/cli.js')
const lab = 'E:/MyFY-Studio-Lab', node = process.env.NODE_REPL_NODE_PATH || process.execPath
const tag = randomBytes(8).toString('hex'), database = `myfy_alipay_qa_${tag}`, origin = 'http://127.0.0.1:4929'
const merchantKeys = () => generateKeyPairSync('rsa', { modulusLength:2048, privateKeyEncoding:{type:'pkcs8',format:'pem'}, publicKeyEncoding:{type:'spki',format:'pem'} })

async function run() {
  if (process.env.MYFY_LOCAL_ALIPAY_QA !== '1') throw Error('Explicit local QA opt-in required')
  await new Promise((resolve,reject) => {const probe=net.createServer();probe.once('error',reject);probe.listen(4929,'127.0.0.1',()=>probe.close(resolve))})
  const params = { host:'127.0.0.1', port:55439, user:'studio_admin', password:fs.readFileSync(path.join(lab,'database.password'),'utf8').trim() }
  const admin = new Client({...params,database:'postgres'}), db = new Client({...params,database}); await admin.connect()
  const application = merchantKeys(), platform = merchantKeys()
  const env = Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(?:path|pathext|systemroot|windir|comspec|temp|tmp|userprofile|localappdata|appdata|programfiles(?:\(x86\))?)$/i.test(key)))
  Object.assign(env,{NODE_ENV:'test', DATABASE_URL:`postgres://studio_admin:${encodeURIComponent(params.password)}@127.0.0.1:55439/${database}?sslmode=disable`, JWT_SECRET:randomBytes(32).toString('hex'), COOKIE_SECRET:randomBytes(32).toString('hex'), ADMIN_EMAIL:'qa@qa.invalid', ADMIN_PASSWORD:randomBytes(32).toString('hex'), DISABLE_MEDUSA_TELEMETRY:'true', MEDUSA_DISABLE_TELEMETRY:'true', AI_DIGEST_CRON_ENABLED:'false', STORE_CORS:origin, ADMIN_CORS:origin, AUTH_CORS:origin, ALIPAY_ENABLED:'true', ALIPAY_ENV:'production', ALIPAY_APP_ID:'2021000000000001', ALIPAY_SELLER_ID:'2088000000000001', ALIPAY_PRIVATE_KEY:application.privateKey, ALIPAY_PUBLIC_KEY:platform.publicKey, ALIPAY_NOTIFY_URL:'https://api.example.com/alipay/notify', ALIPAY_RETURN_ORIGINS:'https://north.example.com,https://craft.example.com', STUDIO_NORTH_URL:'https://north.example.com', STUDIO_CRAFT_URL:'https://craft.example.com', ALIPAY_USD_TO_CNY_RATE:'7.20',ALIPAY_EUR_TO_CNY_RATE:'7.80'})
  const logFile = path.join(lab,`offline-alipay-${tag}.log`), log=fs.openSync(logFile,'wx')
  const launch = args => spawn(node,['--require',path.resolve(__dirname,'alipay-test-loopback.cjs'),cli,...args],{cwd:server,env,windowsHide:true,stdio:['ignore',log,log]})
  const exec = args => new Promise((resolve,reject)=>{const child=launch(args);child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error(`Offline ${args[0]} exited ${code}; private diagnostic ${logFile}`)))})
  const api = async (route,key,body) => {
    const response=await fetch(origin+route,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','x-publishable-api-key':key},...(body===undefined?{}:{body:JSON.stringify(body)})})
    const value=await response.json(); if(!response.ok)throw Error(`${route.split('?')[0]}: ${response.status} ${String(value.message||'').slice(0,300)}`);return value
  }
  let created=false, connected=false, child
  try {
    assert.match(database,/^myfy_alipay_qa_[0-9a-f]{16}$/)
    await admin.query(`CREATE DATABASE ${database}`); created=true; await db.connect(); connected=true
    await exec(['db:migrate']); await exec(['exec','./src/scripts/seed-myfy.ts'])
    await db.query(fs.readFileSync(path.resolve(__dirname,'../deploy/alipay-live.sql'),'utf8'))
    const channels = (await db.query("SELECT id,name FROM sales_channel WHERE name IN ('TEST Shop A','TEST Shop B') ORDER BY name")).rows
    assert.equal(channels.length,2);env.STUDIO_NORTH_CHANNEL_ID=channels[0].id;env.STUDIO_CRAFT_CHANNEL_ID=channels[1].id
    const provider='pp_alipay-sandbox_alipay-sandbox'
    const region=(await db.query("SELECT id FROM region WHERE name='TEST EU'")).rows[0].id
    await db.query('INSERT INTO region_payment_provider(id,region_id,payment_provider_id) VALUES ($1,$2,$3)',[`qa_${tag}`,region,provider])
    child=launch(['start','--host','127.0.0.1','--port','4929'])
    for(let tries=0;tries<100;tries++){if(child.exitCode!==null)throw Error(`Offline server failed to start; ${logFile}`); if(await fetch(origin+'/health').then(r=>r.ok).catch(()=>false)) break;await new Promise(resolve=>setTimeout(resolve,250))}
    const key=(await db.query("SELECT token FROM api_key WHERE title='TEST Shop B'")).rows[0].token
    const config=await api('/store/myfy/alipay/config',key);assert.equal(config.mode,'alipay_production')
    const item=(await db.query("SELECT id FROM product_variant WHERE sku='TEST-1-Small'")).rows[0].id
    const address={country_code:'de',city:'Berlin',postal_code:'10115',address_1:'Fixture only',first_name:'QA',last_name:'Fixture'}
    const {cart}=await api('/store/carts',key,{region_id:region,email:'offline@example.invalid',sales_channel_id:channels[1].id,shipping_address:address,billing_address:address,items:[{variant_id:item,quantity:1}]})
    const methods=await api(`/store/shipping-options?cart_id=${cart.id}`,key);assert.ok(methods.shipping_options.length)
    await api(`/store/carts/${cart.id}/shipping-methods`,key,{option_id:methods.shipping_options[0].id})
    const {payment_collection}=await api('/store/payment-collections',key,{cart_id:cart.id})
    const result=await api(`/store/payment-collections/${payment_collection.id}/payment-sessions?fields=*payment_sessions`,key,{provider_id:provider,data:{cart_id:cart.id,return_url:env.STUDIO_CRAFT_URL+'/de/checkout/alipay-return'}})
    const session=result.payment_collection.payment_sessions[0], data=session.data
    assert.equal(session.provider_id,provider);assert.equal(data.mode,'alipay_production');assert.equal(new URL(data.pay_url).origin,'https://openapi.alipay.com');assert.equal(new URL(data.wap_pay_url).searchParams.get('return_url'),env.STUDIO_CRAFT_URL+'/de/checkout/alipay-return')
    const reference={cart_id:cart.id,out_trade_no:data.out_trade_no}; assert.equal((await api('/store/myfy/alipay/verify',key,reference)).pending,true)
    const notify=async signedAmount=>{const fields={app_id:env.ALIPAY_APP_ID,seller_id:env.ALIPAY_SELLER_ID,out_trade_no:data.out_trade_no,trade_no:'20261130000009999',trade_status:'TRADE_SUCCESS',total_amount:signedAmount};const canonical=Object.keys(fields).sort().map(name=>`${name}=${fields[name]}`).join('&');const signature=sign('RSA-SHA256',Buffer.from(canonical),platform.privateKey).toString('base64');const response=await fetch(origin+'/alipay/notify',{method:'POST',body:new URLSearchParams({...fields,sign_type:'RSA2',sign:signature})});return [response.status,await response.text()]}
    assert.deepEqual(await notify('0.01'),[400,'failure']);assert.deepEqual(await notify(data.cny_amount),[200,'success']); assert.deepEqual(await notify(data.cny_amount),[200,'success'])
    const receipt=await api('/store/myfy/alipay/verify',key,reference);assert.equal(receipt.cart_id,cart.id);assert.equal(receipt.out_trade_no,data.out_trade_no);assert.ok(receipt.order_id)
    assert.equal((await db.query('SELECT count(*)::int AS count FROM order_cart WHERE cart_id=$1 AND deleted_at IS NULL',[cart.id])).rows[0].count,1)
    console.log('PASS: synthetic Craft/EUR Medusa checkout, production URL (not opened), pending return, wrong amount refused, verified notify, duplicate notify, single captured order, matched receipt.')
  } finally {
    if(child && child.exitCode===null){const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited}
    fs.closeSync(log);if(connected)await db.end();if(created)await admin.query(`DROP DATABASE ${database} WITH (FORCE)`);await admin.end()
  }
}
run().catch(error=>{console.error(error.message);process.exitCode=1})
