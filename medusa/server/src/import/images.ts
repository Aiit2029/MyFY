import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { isIP, BlockList } from 'node:net'
import { request as httpsRequest } from 'node:https'
import { request as httpRequest } from 'node:http'
import { Readable } from 'node:stream'
import type { Product } from './model'

export type StoredImage = { id:string; url:string }
export interface ImageOptions {
  fetch?: (url:string, init:{signal:AbortSignal; redirect:'manual'}, address:{address:string;family:number})=>Promise<Response>
  upload: (file:{filename:string;mimeType:string;content:string})=>Promise<StoredImage>
  retrieve: (id:string)=>Promise<StoredImage>
  allowHttp?:boolean
  allowLoopback?:boolean
  /** Opt-in for hosts behind a fake-IP DNS proxy (TUN mode): permit 198.18.0.0/15 answers for DNS names only, never IP literals. */
  allowFakeIpDns?:boolean
  timeoutMs?:number
  maxBytes?:number
}
export type ImageResult = {
  images:{url:string;metadata:{alt:string;source_position:number;source_url_sha256:string}}[]
  sources:Record<string,StoredImage>; alt:Record<string,string>; variants:Record<number,string[]>
  description?:string; bodyImagesCount:number
  downloaded:number; reused:number; failed:{handle:string;position:number;code:string}[]
}
export const sourceHash = (src:string)=>createHash('sha256').update(src).digest('hex')
export function orderedImages(images:Product['images']) {
  const seen=new Set<string>()
  return [...images].sort((a,b)=>a.position-b.position).filter(i=>{if(seen.has(i.src))return false;seen.add(i.src);return true})
}
const IMG_OR_SKIP = /<(script|style)\b[^>]*>[\s\S]*?<\/\1>|<img\b[^>]*>/gi
const IMG_SRC_ATTR = /(?<=[\s/])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i
const decodeAttrUrl = (raw:string)=>raw.trim().replace(/&(?:amp|#38|#x26);/gi,'&')
const encodeAttrUrl = (url:string)=>url.replace(/&/g,'&amp;').replace(/"/g,'&quot;')
export function extractDescriptionImageUrls(html:string):string[] {
  if(!html)return []
  const urls:string[]=[],seen=new Set<string>()
  for(const match of html.matchAll(IMG_OR_SKIP)) {
    if(match[1])continue
    const srcMatch=IMG_SRC_ATTR.exec(match[0])
    if(!srcMatch)continue
    const url=decodeAttrUrl(srcMatch[1]??srcMatch[2]??srcMatch[3]??'')
    if(!/^https?:\/\//i.test(url) || seen.has(url))continue
    seen.add(url);urls.push(url)
  }
  return urls
}
export function rewriteDescriptionImages(html:string, replacements:Map<string,StoredImage>):string {
  if(!html || !replacements.size)return html
  return html.replace(IMG_OR_SKIP,(tag,skipped)=>{
    if(skipped)return tag
    return tag.replace(IMG_SRC_ATTR,(attr,dq,sq,uq)=>{
      const raw=dq??sq??uq??''
      const file=replacements.get(decodeAttrUrl(raw))
      return file ? `src="${encodeAttrUrl(file.url)}"` : attr
    })
  })
}
class ImageError extends Error { constructor(public code:string, public retry=false){super(code)} }
const denied=new BlockList()
for(const [ip,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.168.0.0',16],['192.0.0.0',24],['192.0.2.0',24],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]] as const) denied.addSubnet(ip,prefix,'ipv4')
const fakeIpRange=new BlockList()
fakeIpRange.addSubnet('198.18.0.0',15,'ipv4')
const deniedV6=new BlockList(),globalV6=new BlockList()
globalV6.addSubnet('2000::',3,'ipv6')
for(const [ip,prefix] of [['2002::',16],['2001::',32],['::',128],['::1',128],['::ffff:0:0',96],['fc00::',7],['fe80::',10],['fec0::',10],['ff00::',8],['2001:db8::',32]] as const) deniedV6.addSubnet(ip,prefix,'ipv6')
export const isPrivateAddress=(address:string,family:number)=>family===6
  ? !globalV6.check(address,'ipv6') || deniedV6.check(address,'ipv6')
  : denied.check(address,'ipv4')
const pinnedFetch:NonNullable<ImageOptions['fetch']> = (url,init,address)=>new Promise((resolve,reject)=>{
  const req=(url.startsWith('https:')?httpsRequest:httpRequest)(url,{
    signal:init.signal,
    // Pin the validated DNS answer to prevent DNS rebinding between validation and connection.
    lookup:((_host:any,opts:any,cb:any)=>opts?.all?cb(null,[address]):cb(null,address.address,address.family)) as any,
  },res=>{
    try {
      const empty=[204,205,304].includes(res.statusCode!)
      if(empty)res.resume()
      resolve(new Response(empty?null:Readable.toWeb(res) as ReadableStream,{status:res.statusCode!,headers:Object.fromEntries(Object.entries(res.headers).filter(([,v])=>v!==undefined).map(([k,v])=>[k,Array.isArray(v)?v.join(','):v!]))}))
    } catch(error){res.destroy();reject(error)}
  })
  req.on('error',reject);req.end()
})
export function addressesAllowed(host:string, addresses:{address:string;family:number}[], opts:Pick<ImageOptions,'allowLoopback'|'allowFakeIpDns'>) {
  const fakeIp=(a:{address:string;family:number})=>!!opts.allowFakeIpDns && !isIP(host) && a.family===4 && fakeIpRange.check(a.address,'ipv4')
  const loopback=(a:{address:string})=>!!opts.allowLoopback && (a.address==='127.0.0.1'||a.address==='::1')
  return addresses.length>0 && addresses.every(a=>!isPrivateAddress(a.address,a.family) || fakeIp(a) || loopback(a))
}
async function target(src:string, opts:ImageOptions) {
  let url:URL
  try {url=new URL(src)} catch {throw new ImageError('image_invalid_url')}
  if(url.username || url.password || !(url.protocol==='https:' || opts.allowHttp && url.protocol==='http:')) throw new ImageError('image_invalid_url')
  const host=url.hostname.replace(/^\[|\]$/g,'')
  const addresses=isIP(host)?[{address:host,family:isIP(host)}]:await lookup(host,{all:true})
  if(!addressesAllowed(host,addresses,opts)) throw new ImageError('image_private_target')
  return addresses[0]
}
function extension(bytes:Buffer,type:string) {
  const match = type==='image/png' && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'png'
    : type==='image/jpeg' && bytes[0]===255 && bytes[1]===216 && bytes[2]===255 ? 'jpg'
    : type==='image/gif' && /^(GIF87a|GIF89a)$/.test(bytes.subarray(0,6).toString()) ? 'gif'
    : type==='image/webp' && bytes.subarray(0,4).toString()==='RIFF' && bytes.subarray(8,12).toString()==='WEBP' ? 'webp'
    : type==='image/avif' && bytes.subarray(4,8).toString()==='ftyp' && ['avif','avis'].includes(bytes.subarray(8,12).toString()) ? 'avif' : null
  if(!match)throw new ImageError('image_bad_type')
  return match
}
async function download(src:string,opts:ImageOptions) {
  for(let attempt=0;attempt<3;attempt++) {
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),opts.timeoutMs??20_000)
    try {
      const operation=async()=>{
        let url=src
        for(let hop=0;hop<=3;hop++) {
          const address=await target(url,opts)
          const response=await (opts.fetch??pinnedFetch)(url,{signal:controller.signal,redirect:'manual'},address)
          if([301,302,303,307,308].includes(response.status)) {
            await response.body?.cancel()
            const location=response.headers.get('location')
            if(hop===3 || !location)throw new ImageError('image_redirect_limit')
            url=new URL(location,url).href;continue
          }
          if(!response.ok){await response.body?.cancel();throw new ImageError('image_http_status',response.status>=500)}
          const type=(response.headers.get('content-type')??'').split(';')[0].trim().toLowerCase()
          if(!['image/jpeg','image/png','image/webp','image/gif','image/avif'].includes(type)){await response.body?.cancel();throw new ImageError('image_bad_type')}
          const max=opts.maxBytes??15*1024*1024
          if(Number(response.headers.get('content-length'))>max){await response.body?.cancel();throw new ImageError('image_too_large')}
          const reader=response.body?.getReader();if(!reader)throw new ImageError('image_bad_type')
          const chunks:Uint8Array[]=[];let size=0
          try {for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw new ImageError('image_too_large');chunks.push(value)}} finally {await reader.cancel()}
          const bytes=Buffer.concat(chunks),ext=extension(bytes,type)
          return {bytes,type,ext}
        }
        throw new ImageError('image_redirect_limit')
      }
      return await Promise.race([operation(),new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new ImageError('image_timeout',true)),{once:true}))])
    } catch(e) {
      const error=controller.signal.aborted?new ImageError('image_timeout',true):e instanceof ImageError?e:new ImageError('image_network',true)
      if(!error.retry || attempt===2)throw error
    } finally {clearTimeout(timer)}
  }
  throw new ImageError('image_network')
}
export async function importImages(product:Product, previous:Record<string,StoredImage>, opts:ImageOptions):Promise<ImageResult> {
  const bodyUrls=extractDescriptionImageUrls(product.description??'')
  const result:ImageResult={images:[],sources:{},alt:{},variants:{},bodyImagesCount:bodyUrls.length,downloaded:0,reused:0,failed:[]}
  const images=orderedImages(product.images),completed=new Map<string,StoredImage>()
  const seenSrc=new Set(images.map(i=>i.src))
  const queue:{src:string;position:number}[]=[
    ...images.map(i=>({src:i.src,position:i.position})),
    ...bodyUrls.filter(src=>!seenSrc.has(src)).map(src=>({src,position:0})),
  ]
  let next=0
  await Promise.all(Array.from({length:Math.min(4,queue.length)},async()=>{
    while(next<queue.length){const item=queue[next++],hash=sourceHash(item.src)
      try {
        let file:StoredImage|undefined
        if(previous[hash]) {try {const prior=await opts.retrieve(previous[hash].id);if(prior.id===previous[hash].id && prior.url===previous[hash].url)file=prior}catch{}}
        if(file)result.reused++
        else {const data=await download(item.src,opts);file=await opts.upload({filename:`myfy-${hash.slice(0,16)}.${data.ext}`,mimeType:data.type,content:data.bytes.toString('base64')});result.downloaded++}
        completed.set(item.src,file);result.sources[hash]=file
      } catch(e){result.failed.push({handle:product.handle,position:item.position,code:e instanceof ImageError?e.code:'image_upload_failed'})}
    }
  }))
  for(const item of images){const file=completed.get(item.src);if(!file)continue;result.images.push({url:file.url,metadata:{alt:item.alt,source_position:item.position,source_url_sha256:sourceHash(item.src)}});result.alt[file.url]=item.alt}
  for(const item of product.images){const file=completed.get(item.src);if(file && item.variantPosition!==null)(result.variants[item.variantPosition]??=[]).push(file.url)}
  if(typeof product.description==='string')result.description=rewriteDescriptionImages(product.description,completed)
  result.failed.sort((a,b)=>a.position-b.position)
  return result
}
