import { mkdir, open, FileHandle } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { Format, Parsed } from './model'
import { LIMITS, parseCatalogV1Csv, parseShopifyCsv } from './parser'
import { Plan } from './plan'
export interface Flags { file:string;format:Format;currency?:string;salesChannel?:string;salesChannelId?:string;commit:boolean;attachImageUrls:boolean;downloadImages:boolean;allowFakeIpDns:boolean;report:string }
export function flags(args:string[]):Flags {
  const result:Record<string,any>={commit:false,attachImageUrls:false,downloadImages:false,allowFakeIpDns:false}
  const names = {'--file':'file','--format':'format','--currency':'currency','--sales-channel':'salesChannel','--sales-channel-id':'salesChannelId','--report':'report'}
  const seen = new Set<string>()
  for(let i=0;i<args.length;i++) {
    const arg=args[i]; if(arg==='--') continue
    if(seen.has(arg)) throw Error('Duplicate CLI flag'); seen.add(arg)
    if(arg==='--commit') result.commit=true
    else if(arg==='--download-images') result.downloadImages=true
    else if(arg==='--allow-fake-ip-dns') result.allowFakeIpDns=true
    else if(arg==='--attach-image-urls') result.attachImageUrls=true
    else if(names[arg] && args[i+1] && !args[i+1].startsWith('--')) result[names[arg]]=args[++i]
    else throw Error('Unknown flag or missing flag value')
  }
  if(!result.file || !['shopify','catalog-v1'].includes(result.format)) throw Error('--file and explicit --format shopify|catalog-v1 required')
  if(result.downloadImages && result.attachImageUrls) throw Error('Choose one image mode')
  if(result.allowFakeIpDns && !result.downloadImages) throw Error('--allow-fake-ip-dns requires --download-images')
  if(result.salesChannel && result.salesChannelId) throw Error('Choose one sales channel selector')
  if(result.commit && !result.salesChannel && !result.salesChannelId) throw Error('Sales channel required for commit')
  if(result.currency && !/^[a-z]{3}$/.test(result.currency)) throw Error('--currency must be a lowercase ISO code')
  result.report ??= resolve('.import-reports',`${Date.now()}-${process.pid}.json`)
  if(resolve(result.report)===resolve(result.file)) throw Error('Report cannot overwrite source')
  return result as Flags
}
export async function readInput(f:Flags):Promise<Parsed> {
  const file=await open(f.file,'r')
  try { const buf=Buffer.alloc(LIMITS.bytes+1); const {bytesRead}=await file.read(buf,0,buf.length,0); return (f.format==='shopify'?parseShopifyCsv:parseCatalogV1Csv)(buf.subarray(0,bytesRead)) } finally { await file.close() }
}
export async function reserveReport(f:Flags) {
  await mkdir(dirname(resolve(f.report)),{recursive:true})
  return open(f.report,'wx',0o600)
}
export async function report(f:Flags, parsed:Parsed, plan:Plan, written:string[], output:FileHandle, failure?:string, images={would_download:0,downloaded:0,reused:0,failed:[] as {handle:string;position:number;code:string}[]}) {
  // Report deliberately excludes source values, URLs, metadata and environment credentials.
  const summary={rows:parsed.rowCount,products:parsed.products.length,variants:parsed.products.reduce((n,p)=>n+p.variants.length,0),create:plan.create.length,update:plan.update.length,unchanged:plan.unchanged.length,blocked:plan.blocked.length,needs_review:plan.needsReview.length,committed:written.length,images_would_download:images.would_download,images_downloaded:images.downloaded,images_reused:images.reused,images_failed:images.failed.length}
  const safeIssue=(i:Parsed['errors'][number])=>({row:i.row,code:i.code})
  const data={mode:f.commit?'commit':'dry-run',digest:parsed.digest,format:parsed.format,summary,errors:parsed.errors.map(safeIssue),warnings:parsed.warnings.map(safeIssue),plan:{create:plan.create.map(e=>e.handle),update:plan.update.map(e=>e.handle),unchanged:plan.unchanged.map(e=>e.handle),blocked:plan.blocked,needsReview:plan.needsReview},written,failure,image_failures:images.failed}
  try { await output.writeFile(JSON.stringify(data,null,2)+'\n') } finally { await output.close() }
  console.log(JSON.stringify(summary)); for(const i of data.errors.slice(0,10)) console.log(JSON.stringify(i)); for(const i of plan.blocked.slice(0,10)) console.log(JSON.stringify(i))
}
