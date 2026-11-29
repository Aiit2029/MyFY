import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { deflateSync } from 'node:zlib'
import { addressesAllowed, extractDescriptionImageUrls, importImages, ImageOptions, isPrivateAddress, rewriteDescriptionImages } from './images'
import type { Product } from './model'
// Generate a one-pixel PNG, including chunk CRCs, entirely in the test.
function png() {
 const chunk=(type:string,data:Buffer)=>{const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const byte of body){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,sum])}
 const header=Buffer.alloc(13);header.writeUInt32BE(1,0);header.writeUInt32BE(1,4);header[8]=8;header[9]=6
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,255,0,0,255]))),chunk('IEND',Buffer.alloc(0))])
}
test('local synthetic image server: validation, retries, ordering, reuse and failure isolation',async()=>{
 const bytes=png(),hits:Record<string,number>={},uploads:any[]=[]
 const server=createServer((req,res)=>{
  const path=req.url!;hits[path]=(hits[path]??0)+1
  if(path==='/empty'){res.writeHead(204);res.end();return}
  if(path==='/timeout')return
  if(path==='/loop'){res.writeHead(302,{location:'/loop'});res.end();return}
  if(path==='/redirect-private'){res.writeHead(302,{location:'http://10.0.0.1/test'});res.end();return}
  if(path==='/retry' && hits[path]===1){res.writeHead(500);res.end();return}
  if(path==='/always500'){res.writeHead(500);res.end();return}
  res.setHeader('Content-Type',path==='/type'?'text/html':'image/png')
  if(path==='/large')res.setHeader('Content-Length',16*1024*1024)
  res.end(path==='/magic'?Buffer.from('TEST not an image'):path==='/chunked-large'?Buffer.alloc(2048):bytes)
 })
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
 const port=(server.address() as any).port,base=`http://127.0.0.1:${port}`
 const make=(paths:string[])=>({handle:'test-images',images:paths.map((path,i)=>({src:base+path,position:i+1,alt:`TEST alt ${i}`,variantPosition:null}))} as Product)
 const opts:ImageOptions={allowHttp:true,allowLoopback:true,upload:async input=>{uploads.push(input);return {id:input.filename,url:`https://example.com/${input.filename}`}},retrieve:async id=>({id,url:`https://example.com/${id}`})}
 try {
  const product=make(['/b','/a','/b']);product.images[0].position=2;product.images[1].position=1;product.images[2].variantPosition=1
  const first=await importImages(product,{},opts)
  assert.equal(first.downloaded,2);assert.equal(uploads.length,2);assert.equal(first.images[0].metadata.alt,'TEST alt 1');assert.equal(first.alt[first.images[0].url],'TEST alt 1');assert.equal(first.variants[1][0],first.images[1].url)
  assert.match(uploads[0].filename,/^myfy-[a-f0-9]{16}\.png$/)
  const repeat=await importImages(product,first.sources,opts);assert.equal(repeat.reused,2);assert.equal(uploads.length,2)
  const missing=await importImages(product,first.sources,{...opts,retrieve:async()=>{throw Error('TEST removed')}});assert.equal(missing.downloaded,2)
  for(const [path,code] of [['/empty','image_bad_type'],['/type','image_bad_type'],['/magic','image_bad_type'],['/large','image_too_large'],['/loop','image_redirect_limit'],['/timeout','image_timeout'],['/redirect-private','image_private_target'],['/always500','image_http_status']] as const){const result=await importImages(make([path]),{},{...opts,timeoutMs:100});assert.equal(result.failed[0]?.code,code,path);assert.equal(result.images.length,0);assert.ok(!JSON.stringify(result.failed).includes(base))}
  assert.equal(hits['/loop'],4);assert.equal(hits['/always500'],3)
  assert.equal((await importImages(make(['/chunked-large']),{},{...opts,maxBytes:1024})).failed[0].code,'image_too_large')
  const retry=await importImages(make(['/retry','/magic']),{},opts);assert.equal(retry.downloaded,1);assert.equal(retry.failed.length,1);assert.equal(hits['/retry'],2)
  assert.equal((await importImages(make(['/a']),{},{...opts,allowLoopback:false})).failed[0].code,'image_private_target')
  assert.equal((await importImages(make(['/a']),{},{...opts,allowHttp:false})).failed[0].code,'image_invalid_url')
  const credentials=make(['/a']);credentials.images[0].src=`http://user:pass@127.0.0.1:${port}/a`
  assert.equal((await importImages(credentials,{},opts)).failed[0].code,'image_invalid_url')
 } finally {server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()))}
})
test('injected transport caps concurrency at four and retries network failures',async()=>{
 let active=0,peak=0,calls=0
 const product={handle:'test-concurrency',images:Array.from({length:9},(_,i)=>({src:`https://127.0.0.1/test-${i}`,position:i,alt:'TEST',variantPosition:null}))} as Product
 const result=await importImages(product,{}, {allowLoopback:true,fetch:async()=>{calls++;if(calls===1)throw Error('TEST network');active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,5));active--;return new Response(png(),{headers:{'content-type':'image/png'}})},upload:async input=>({id:input.filename,url:`https://example.com/${input.filename}`}),retrieve:async()=>{throw Error('TEST absent')}})
 assert.equal(result.downloaded,9);assert.equal(peak,4);assert.equal(calls,10)
})

test('TEST address classification keeps public IPv4 separate from mapped IPv6 rules (no network)',()=>{
 assert.equal(isPrivateAddress('93.184.216.34',4),false)
 assert.equal(isPrivateAddress('2606:2800:220:1:248:1893:25c8:1946',6),false)
 for(const address of ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.0.1','169.254.1.1','0.0.0.0'])assert.equal(isPrivateAddress(address,4),true,address)
 for(const address of ['::1','::','::ffff:127.0.0.1','fc00::1','fe80::1','fec0::1','64:ff9b::7f00:1','2002:7f00:1::'])assert.equal(isPrivateAddress(address,6),true,address)
})

test('TEST hostname transport pins DNS with Node all-address lookup callbacks',async()=>{
 const server=createServer((_req,res)=>{res.setHeader('Content-Type','image/png');res.end(png())})
 await new Promise<void>(resolve=>server.listen(0,'localhost',resolve))
 try {
  const product={handle:'test-hostname',images:[{src:`http://localhost:${(server.address() as any).port}/TEST.png`,position:1,alt:'TEST',variantPosition:null}]} as Product
  const result=await importImages(product,{}, {allowHttp:true,allowLoopback:true,upload:async file=>({id:file.filename,url:`https://example.com/${file.filename}`}),retrieve:async()=>{throw Error('TEST absent')}})
  assert.equal(result.downloaded,1);assert.deepEqual(result.failed,[])
 } finally {server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()))}
})

test('fake-IP DNS opt-in permits only 198.18.0.0/15 answers for DNS names',()=>{
 const fake=[{address:'198.18.0.1',family:4}]
 assert.equal(addressesAllowed('cdn.example.com',fake,{}),false)
 assert.equal(addressesAllowed('cdn.example.com',fake,{allowFakeIpDns:true}),true)
 assert.equal(addressesAllowed('cdn.example.com',[{address:'198.19.255.254',family:4}],{allowFakeIpDns:true}),true)
 assert.equal(addressesAllowed('198.18.0.1',fake,{allowFakeIpDns:true}),false)
 for(const address of ['127.0.0.1','10.0.0.1','192.168.1.1','169.254.169.254','198.20.0.1'])assert.equal(addressesAllowed('cdn.example.com',[{address,family:4}],{allowFakeIpDns:true}),address==='198.20.0.1',address)
 assert.equal(addressesAllowed('cdn.example.com',[...fake,{address:'10.0.0.1',family:4}],{allowFakeIpDns:true}),false)
})

test('description HTML images are extracted, deduped with gallery, rewritten and reused safely',async()=>{
 const html='<style>.x{background:url(https://example.com/css.png)}</style><script>var s="<img src=\\"https://example.com/js.png\\">";</script><figure><img data-src="https://example.com/lazy.png" src="https://example.com/a.png?w=1&amp;h=2"><img src=\'https://example.com/b.png\'><img src="data:image/png;base64,abc"><img src="/relative.png"></figure>'
 assert.deepEqual(extractDescriptionImageUrls(html),['https://example.com/a.png?w=1&h=2','https://example.com/b.png'])

 const bytes=png(),uploads:any[]=[]
 const server=createServer((req,res)=>{
  if(req.url==='/bad'){res.writeHead(404);res.end();return}
  res.setHeader('Content-Type','image/png');res.end(bytes)
 })
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
 const port=(server.address() as any).port,base=`http://127.0.0.1:${port}`
 const opts:ImageOptions={allowHttp:true,allowLoopback:true,upload:async input=>{uploads.push(input);return {id:input.filename,url:`https://cdn.example.com/${input.filename}`}},retrieve:async id=>({id,url:`https://cdn.example.com/${id}`})}
 try {
  const product={
   handle:'test-body-images',
   description:`<p><img src="${base}/shared.png?a=1&amp;b=2" alt="shared"><img src="${base}/body-only.png"><img src="${base}/bad"></p>`,
   images:[{src:`${base}/shared.png?a=1&b=2`,position:1,alt:'TEST shared',variantPosition:null}],
  } as Product
  const first=await importImages(product,{},opts)
  assert.equal(first.bodyImagesCount,3)
  assert.equal(first.downloaded,2)
  assert.equal(uploads.length,2)
  assert.equal(first.failed.length,1)
  assert.equal(first.failed[0].position,0)
  assert.equal(first.failed[0].code,'image_http_status')
  assert.ok(!JSON.stringify(first.failed).includes(base))
  assert.ok(first.description?.includes(`src="${first.images[0].url}"`))
  assert.ok(first.description?.includes('https://cdn.example.com/myfy-'))
  assert.ok(first.description?.includes(`src="${base}/bad"`))
  assert.ok(!first.description?.includes(`${base}/body-only.png`))

  const repeat=await importImages({...product,description:`<p><img src="${base}/shared.png?a=1&amp;b=2"><img src="${base}/body-only.png"></p>`},first.sources,opts)
  assert.equal(repeat.reused,2)
  assert.equal(repeat.downloaded,0)
  assert.equal(uploads.length,2)
  assert.equal(rewriteDescriptionImages('<p><img src="https://example.com/a.png"></p>',new Map()),'<p><img src="https://example.com/a.png"></p>')
 } finally {server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()))}
})
