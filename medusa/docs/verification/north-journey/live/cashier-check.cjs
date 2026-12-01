const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const https = require('node:https')
const zlib = require('node:zlib')
const {spawn,spawnSync} = require('node:child_process')
for (const name of ['DEBUG','PWDEBUG','NODE_DEBUG','SSLKEYLOGFILE','CHROME_LOG_FILE','NODE_V8_COVERAGE']) delete process.env[name]
const {chromium} = require('node:module').createRequire(path.join(__dirname,'../../../../storefront/package.json'))('@playwright/test')
const assert = require('node:assert/strict')
const wait = ms => new Promise(resolve => setTimeout(resolve,ms))
const gate = 'https://openapi-sandbox.dl.alipaydev.com/gateway.do'
const sandbox = ['openapi','unitradeprod','cashier','excashier'].map(prefix=>`${prefix}-sandbox.dl.alipaydev.com`)
const assets = ['a.alipayobjects.com','as.alipayobjects.com','gw.alipayobjects.com','t.alipayobjects.com']
const label = 'North sandbox display check'
const output = path.join(__dirname,'cashier-visibility-20261130.json')
const approvedDisplay = new Set()
const sshArgs = () => ['-T','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8','-i',process.env.NORTH_QA_IDENTITY]
function kind(url,resource,signed) {
  if(url.protocol!=='https:' || url.username || url.password || url.port) return null
  if(url.href===signed && url.origin+url.pathname===gate) return 'signed-entry'
  if(sandbox.includes(url.hostname) && !url.searchParams.has('method') && !/(?:refund|capture|verify|submit|confirmpay|payconfirm|execute|dopay|dologin|authcode)/i.test(url.pathname)) {
    if(resource==='document' && approvedDisplay.has(url.origin+url.pathname))return 'display'
    if(resource==='document' && /^(?:\/appAssign\.htm|\/(?:standard|cashier|checkout|payment|trade|express)\/(?:[a-z-/]*\/)?(?:cashier|main|index|view|auth|home|gateway|pay|desk|trade|payment)(?:[.](?:htm[l]?|do))?\/?|\/cashier(?:\.htm[l]?|\/)?|\/(?:error|exception)(?:[/a-z.-]+)?)$/i.test(url.pathname)) return 'display'
    if(['image','xhr','fetch'].includes(resource) && /(?:qrcode|qrCodeImg|qrpay|queryStatus|queryPaymentStatus)/i.test(url.pathname)) return 'display-data'
  }
  if((sandbox.includes(url.hostname)||assets.includes(url.hostname)) && ['image','stylesheet','script','font'].includes(resource) && /\.(?:css|js|png|jpeg|jpg|gif|woff2?|ttf|svg|ico)$/i.test(url.pathname) && [...url.searchParams].every(([key,value])=>/^(?:v|version|t|_t|_v|hash)$/i.test(key)&&/^[a-z0-9._-]{1,80}$/i.test(value))) return 'static'
  return null
}
function classify(text,title,{qr=false,payLink=false,amountElement=false}={}) {
  const exact=/(?:^|[^\d.])0\.01(?!\d)/.test(text)
  const currencyAmount=/(?:¥|￥|CNY|RMB)\s*0\.01(?!\d)|(?:^|[^\d.])0\.01\s*(?:元|CNY|RMB)/i.test(text) || (exact && amountElement)
  const scan=/扫码(?:支付|付款)|扫一扫(?:支付|付款)|扫码支付|扫一扫.{0,14}(?:立即支付|完成支付|付款)|scan.{0,12}(?:to pay|and pay)/i.test(text)
  const cashierTitle=/收银台|cashier/i.test(title)
  const errorCode=(text.match(/\b(?:ACQ\.[A-Z_]{3,50}|(?:isv|isp)\.[a-z.-]{3,60}|ILLEGAL_[A-Z_]{2,44}|INVALID_[A-Z_]{2,44}|ACCESS_FORBIDDEN|SYSTEM_ERROR|TRADE_NOT_EXIST)\b/i)||[])[0]||null
  const errorPage=Boolean(errorCode)||/出错了|错误码[：:]|错误代码|访问出错|交易创建失败|交易失败|交易已关闭|请求已过期|暂时无法支付|系统异常|系统繁忙|请求参数有误|access denied/i.test(text)
  return {exactAmount:exact,currencyAmount,subjectVisible:text.includes(label),cashierTitle,scanPaymentText:scan,qrVisible:qr,visiblePayControl:payLink,errorCode,errorPage,loginText:/登录|log\s?in/i.test(text),cashierVisible:!errorPage && currencyAmount && ((qr&&scan)||(payLink&&(cashierTitle||text.includes(label))))}
}
function checks() {
  assert(!kind(new URL('https://openapi.alipay.com/gateway.do'),'document',''))
  assert(!kind(new URL('https://cashier-sandbox.dl.alipaydev.com/standard/submitPay.htm'),'document',''))
  assert.equal(kind(new URL('https://unitradeprod-sandbox.dl.alipaydev.com/appAssign.htm'),'document',''),'display')
  assert(!classify('North sandbox cashier check 0.01 账户登录 扫一扫登录','支付宝',{qr:true}).cashierVisible)
  assert(!classify('错误代码：ILLEGAL_SIGN 0.01 元 扫码付款','收银台',{qr:true}).cashierVisible)
  assert(classify('0.01 元 扫码付款','支付宝 - 网上支付 安全快速',{qr:true}).cashierVisible)
}
function issueOnce(){
  const script=`try{const helpers=require('./src/modules/alipay-sandbox/crypto.js'), config=helpers.resolveAlipayConfigFromEnv(); if(process.env.ALIPAY_ENABLED==='false'||config.env!=='sandbox'||helpers.resolveAlipayGateway(config).gateway!==${JSON.stringify(gate)}||!helpers.isAlipayLiveConfigured(config))process.exit(4);const result=helpers.buildAlipayPagePayUrl({config,outTradeNo:'NQA'+Date.now()+require('node:crypto').randomBytes(7).toString('hex'),totalAmount:'0.01',subject:${JSON.stringify(label)},method:'alipay.trade.page.pay',notifyUrl:'',returnUrl:''});if(result.mode!=='alipay_sandbox'||!result.payUrl||result.params.notify_url||result.params.return_url)process.exit(5);process.stdout.write(result.payUrl)}catch{process.exit(6)}`
  const remote='container=$(docker ps -q --filter label=com.docker.compose.project=medusa --filter label=com.docker.compose.service=medusa-server); test "$(printf %s "$container" | wc -c)" -eq 12 && docker exec -i "$container" node -'
  const result=spawnSync('ssh.exe',[...sshArgs(),process.env.NORTH_QA_SSH_TARGET,remote],{input:script,encoding:'utf8',windowsHide:true,timeout:20000,maxBuffer:32768})
  if(result.status!==0) throw new Error('signer-unavailable')
  const url=new URL(result.stdout.trim()), params=url.searchParams, biz=JSON.parse(params.get('biz_content'))
  if(url.origin+url.pathname!==gate||params.get('sign_type')!=='RSA2'||!params.get('sign')||params.get('method')!=='alipay.trade.page.pay'||params.has('notify_url')||params.has('return_url')||biz.total_amount!=='0.01'||biz.subject!==label||!/^NQA/.test(biz.out_trade_no))throw new Error('signer-output-rejected')
  return url.href
}
async function freePort(){const server=net.createServer();await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port}
async function tunnel(){
  const ports=new Map();for(const host of sandbox)ports.set(host,await freePort())
  const args=[...ports].flatMap(([host,port])=>['-L',`127.0.0.1:${port}:${host}:443`]);const child=spawn('ssh.exe',[...sshArgs(),'-N','-o','ExitOnForwardFailure=yes',...args,process.env.NORTH_QA_SSH_TARGET],{windowsHide:true,stdio:'ignore'})
  try{ for(let attempt=0;attempt<50&&child.exitCode===null;attempt++){await wait(140); const up=await new Promise(resolve=>{const socket=net.connect(ports.values().next().value,'127.0.0.1');socket.once('connect',()=>{socket.destroy();resolve(true)});socket.once('error',()=>resolve(false))});if(up)return {child,ports}}throw new Error('transport-not-ready')}catch(error){child.kill();throw error}
}
function get(url,ports,headers){return new Promise((resolve,reject)=>{
  const via=ports.get(url.hostname);const req=https.request({method:'GET',host:via?'127.0.0.1':url.hostname,port:via||443,servername:url.hostname,rejectUnauthorized:true,path:url.pathname+url.search,timeout:12000,headers:{...headers,host:url.hostname,'accept-encoding':'identity'}},res=>{
    const chunks=[];let length=0;res.on('data',part=>{length+=part.length;if(length>6*1024*1024){req.destroy();return reject(new Error('response-too-large'))}chunks.push(part)});res.on('error',reject);res.on('end',()=>{try{let body=Buffer.concat(chunks);const encoding=res.headers['content-encoding'];if(encoding==='gzip')body=zlib.gunzipSync(body);else if(encoding==='br')body=zlib.brotliDecompressSync(body);else if(encoding==='deflate')body=zlib.inflateSync(body);resolve({status:res.statusCode,headers:res.headers,body})}catch{reject(new Error('decode-failed'))}})
  });req.on('timeout',()=>req.destroy(new Error('transport-timeout')));req.on('error',reject);req.end()
})}
function cookieFor(header,url){
  const parts=header.split(';').map(value=>value.trim()), first=parts.shift(),split=first.indexOf('=');if(split<1)return null
  const cookie={name:first.slice(0,split),value:first.slice(split+1),domain:url.hostname,path:url.pathname.replace(/\/[^/]*$/,'/')||'/',secure:true}
  for(const part of parts){const [name,...rest]=part.split('='),value=rest.join('=');switch(name.toLowerCase()){case 'domain':{const domain=value.toLowerCase().replace(/^\./,'');if(![...sandbox,'dl.alipaydev.com','alipaydev.com'].includes(domain)||!(url.hostname===domain||url.hostname.endsWith('.'+domain)))return null;cookie.domain='.'+domain;break}case 'path': if(value.startsWith('/'))cookie.path=value;break;case 'httponly':cookie.httpOnly=true;break;case 'max-age':if(Number.isFinite(Number(value)))cookie.expires=Math.max(1,Math.floor(Date.now()/1000)+Number(value));break}}
  return cookie
}
function safePath(url){return /^[a-z./_-]{1,85}$/i.test(url.pathname)?url.pathname:'[path withheld]'}
async function reviewDisplay(url) {
  if(!process.stdin.isTTY || url.protocol!=='https:' || url.port || url.username || url.password || !sandbox.includes(url.hostname) || url.searchParams.has('method') || safePath(url)==='[path withheld]' || /refund|capture|verify|submit|confirm|execute|doPay|doLogin|authcode|signIn|payPassword|authLogin/i.test(url.pathname))return false
  const display=url.origin+url.pathname
  console.log('Review proposed GET display path (parameters withheld): '+display+'; enter allow-display or stop.')
  const lineReader=require('node:readline').createInterface({input:process.stdin,terminal:false})
  const answer=await new Promise(resolve=>{const timer=setTimeout(()=>resolve('stop'),85000);lineReader.once('line',line=>{clearTimeout(timer);resolve(line.trim())})});lineReader.close()
  if(answer!=='allow-display')return false
  approvedDisplay.add(display);return true
}
async function main(){
  checks();if(!process.argv.includes('--authorized-single-sandbox')){console.log('Offline checks passed; no network or signing.');return}
  if(!process.env.NORTH_QA_SSH_TARGET || !process.env.NORTH_QA_IDENTITY)throw new Error('setup')
  if(fs.existsSync(output))throw new Error('existing-evidence')
  const record={startedAt:new Date().toISOString(),scope:'deployed North signing component, Singapore egress; no storefront cart',currency:'CNY',amount:'0.01',signed:false,documentResponses:[],blocked:[],markers:null,signedGatewayFetches:0,nonGetRequestsSent:0,operatorClicks:0}
  let browser, connection, signed, reserved=false
  const save=()=>{if(reserved)fs.writeFileSync(output,JSON.stringify(record,null,2)+'\n')}
  try{
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-referrers','--disable-background-networking','--disable-quic','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>']})
    const ctx=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',locale:'zh-CN',viewport:{width:1365,height:850}});await ctx.routeWebSocket('**/*',socket=>socket.close());const page=await ctx.newPage();const ua=await page.evaluate(()=>navigator.userAgent)
    connection=await tunnel();await get(new URL(gate),connection.ports,{'user-agent':ua})
    const headers={'user-agent':ua,'accept-language':'zh-CN,zh;q=0.9,en;q=0.6','accept':'text/html,application/xhtml+xml,*/*;q=0.8'}
    const cache=new Map();let first=true,terminal=null
    function denied(url,verb,resource){const item={method:verb,host:[...sandbox,...assets].includes(url.hostname)?url.hostname:'other-origin',path:[...sandbox,...assets].includes(url.hostname)?safePath(url):'[withheld]',resource};if(record.blocked.length<30 && !record.blocked.some(old=>JSON.stringify(old)===JSON.stringify(item)))record.blocked.push(item)}
    async function load(url,resource){
      if(!kind(url,resource,signed))throw new Error('unapproved-resource');if(url.href===signed){if(!first)throw new Error('duplicate-entry-blocked');first=false;record.signedGatewayFetches++;save()}
      const cookies=sandbox.includes(url.hostname)?await ctx.cookies(url.href):[]
      const response=await get(url,connection.ports,{...headers,...(cookies.length?{cookie:cookies.map(cookie=>`${cookie.name}=${cookie.value}`).join('; ')}:{})})
      if(sandbox.includes(url.hostname))for(const raw of response.headers['set-cookie']||[]){const item=cookieFor(raw,url);if(item)await ctx.addCookies([item]).catch(()=>{})}
      if(resource==='document'){record.documentResponses.push({host:url.hostname,path:safePath(url),status:response.status});save()}
      return response
    }
    await ctx.route('**/*',async route=>{const req=route.request();let url;try{url=new URL(req.url());const resource=req.resourceType();if(req.method()!=='GET'||!kind(url,resource,signed)){denied(url,req.method(),resource);return await route.abort()}
      const cached=cache.get(url.href);if(cached)cache.delete(url.href);const response=cached||await load(url,resource);const follow=response.status>=300&&response.status<400&&response.headers.location
      if(follow){const dest=new URL(response.headers.location,url);if(!kind(dest,resource,signed)){denied(dest,'GET',resource);return await route.abort()}if(resource!=='document')return await route.abort();const safeDest=dest.href.replace(/&/g,'&amp;').replace(/"/g,'&quot;');return await route.fulfill({status:200,contentType:'text/html',body:`<meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=${safeDest}">`})}
      if(resource==='document' && req.frame()===page.mainFrame())terminal={url:url.href,status:response.status}
      const servedHeaders={'content-type':response.headers['content-type']||'application/octet-stream','referrer-policy':'no-referrer','cache-control':'no-store'};if(resource==='document') servedHeaders['content-security-policy']="form-action 'none'; worker-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'self'"
      await route.fulfill({status:response.status,headers:servedHeaders,body:response.body})
    }catch{await route.abort().catch(()=>{})}})
    await ctx.route('https://preflight.invalid/check',r=>r.fulfill({status:200,contentType:'text/html',body:'<title>isolated fixture</title>'}));await page.goto('https://preflight.invalid/check');assert.equal(await page.title(),'isolated fixture');await ctx.unroute('https://preflight.invalid/check')
    fs.writeFileSync(output,JSON.stringify(record),{flag:'wx'});reserved=true;signed=issueOnce();record.signed=true;save();let url=new URL(signed)
    for(let hops=0;hops<10;hops++){if(!kind(url,'document',signed)&&!(await reviewDisplay(url))){denied(url,'GET','document');throw new Error('unapproved-display-redirect')}const response=await load(url,'document');if(response.status>=300&&response.status<400&&response.headers.location){url=new URL(response.headers.location,url);continue}cache.set(url.href,response);break}
    if(!cache.size)throw new Error('redirect-limit');await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:20000}).catch(()=>{})
    for(let attempt=0;attempt<30;attempt++){await wait(450);const current=new URL(page.url());if(!terminal||terminal.url!==current.href||!sandbox.includes(current.hostname))continue
      const rendered=await page.evaluate(()=>{const shown=el=>{const rect=el.getBoundingClientRect();return rect.width>0&&rect.height>0&&getComputedStyle(el).visibility!=='hidden'};const qr=[...document.querySelectorAll('img,canvas,svg')].some(el=>shown(el)&&el.getBoundingClientRect().width>=60&&el.getBoundingClientRect().height>=60&&(el.tagName!=='IMG'||el.complete&&el.naturalWidth>=40)&&/qr.?code|barcode|二维码/.test([el.id,el.className,el.getAttribute('alt'),el.parentElement?.className,el.getAttribute('src')?.split('?')[0]].join(' ').toLowerCase()));const payLink=[...document.querySelectorAll('button,a,input[type=button],input[type=submit]')].some(el=>shown(el)&&/登录(?:支付宝)?[账帐]户(?:付[款账]|支付)|使用[账帐]户(?:付款|支付)|立即支付|确认付款|pay now|log in to pay/i.test(el.innerText||el.value||''));const amountElement=[...document.querySelectorAll('[class*=amount],[id*=amount],[class*=Amount],[class*=money]')].some(el=>shown(el)&&/^\s*[¥￥]?\s*0\.01\s*(元)?\s*$/.test(el.innerText||''));return {text:(document.body?.innerText||'').slice(0,20000),title:document.title,qr,payLink,amountElement}}).catch(()=>null)
      if(!rendered)continue;record.markers=classify(rendered.text,rendered.title,rendered);record.finalHost=current.hostname;record.finalHttp=terminal.status;if(terminal.status>=400||record.markers.errorPage||record.markers.cashierVisible)break
    }
    record.result=record.finalHttp>=200&&record.finalHttp<300&&record.markers?.cashierVisible?'cashier-visible-no-payment':record.markers?.errorPage?'gateway-displayed-error':'cashier-not-confirmed'
  }catch(error){record.result=/^(signer-unavailable|signer-output-rejected|redirect-limit|transport-not-ready|transport-timeout|unapproved-display-redirect|duplicate-entry-blocked|ECONNRESET|ETIMEDOUT)$/.test(error.code||error.message)?(error.code||error.message):'verification-interrupted'}finally{signed=null;if(browser)await browser.close().catch(()=>{});if(connection)connection.child.kill();record.finishedAt=new Date().toISOString();save();console.log(JSON.stringify(record,null,2))}
}
main().catch(()=>{console.error('Preparation failed or existing evidence is present. No new attempt.');process.exitCode=1})
