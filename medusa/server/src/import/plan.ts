import { createHash } from 'node:crypto'
import { Parsed, Product } from './model'
import { fold } from './parser'
export const IMPORTER_VERSION = '1.2.2'
const targetOptions = (p:Product) => p.options.length ? p.options : [{name:'Title',values:['Default Title']}]
export interface ExistingProduct { id: string; handle: string; status: string; metadata?: Record<string, any> | null; variants: {id:string;sku?:string|null;metadata?:Record<string,any>|null;options?:{value:string;option?:{title:string}}[];prices?:{currency_code:string;price_list_id?:string|null;rules_count?:number}[]}[]; options?: {id:string;title:string;values:{value:string}[]}[]; sales_channels: {id:string}[] }
export interface Snapshot { products: ExistingProduct[]; skus: {sku:string;handle:string}[]; currencies: string[] }
export interface Settings { currency?: string; salesChannelId?: string; attachImageUrls?: boolean; downloadImages?: boolean }
export interface Entry { handle:string; hash:string; product:Product; existing?:ExistingProduct; reviewFlags:string[] }
export interface Plan { create:Entry[]; update:Entry[]; unchanged:Entry[]; blocked:{handle:string;code:string}[]; needsReview:{handle:string;reasons:string[]}[] }
const tuple = (p:Product, values:Record<string,string>) => JSON.stringify(targetOptions(p).map(o=>fold(values[o.name] ?? '')))
function matches(p:Product, v:Product['variants'][number], e:ExistingProduct['variants'][number]) {
  if (v.sku) return !!e.sku && fold(e.sku)===fold(v.sku)
  if (e.sku) return false
  const values = e.options?.length ? Object.fromEntries(e.options.map(o=>[o.option?.title ?? '',o.value])) : e.metadata?.myfy_import?.option_values
  return !!values && tuple(p,values)===tuple(p,p.options.length?v.optionValues:{Title:'Default Title'})
}
export function planImport(parsed:Parsed, snapshot:Snapshot, settings:Settings):Plan {
  const plan:Plan = {create:[],update:[],unchanged:[],blocked:[],needsReview:[]}
  if (parsed.errors.length) plan.blocked.push({handle:'*',code:'parser_errors'})
  if (!parsed.products.length) plan.blocked.push({handle:'*',code:'empty_import'})
  if (settings.currency && (!/^[a-z]{3}$/.test(settings.currency) || !snapshot.currencies.includes(settings.currency))) plan.blocked.push({handle:'*',code:'currency_not_in_region'})
  const seen = new Set<string>()
  for (const p of parsed.products) {
    const existing = snapshot.products.find(v=>v.handle===p.handle)
    const block = (code:string) => plan.blocked.push({handle:p.handle,code})
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.handle) || p.handle.length>255) block('invalid_handle')
    if (existing?.status === 'published') block('already_published')
    if (existing?.variants.some(v=>!p.variants.some(n=>matches(p,n,v)))) block('existing_variant_omitted')
    const optionTuples=new Set<string>()
    for (const v of p.variants) {
      const key=tuple(p,p.options.length?v.optionValues:{Title:'Default Title'})
      if(!v.sku && optionTuples.has(key))block('duplicate_variant_options')
      if(!v.sku)optionTuples.add(key)
      if ([...v.sku].length>64) block('sku_too_long')
      if (v.sku && seen.has(fold(v.sku))) block('duplicate_sku'); if(v.sku) seen.add(fold(v.sku))
      if (v.sku && snapshot.skus.some(s=>fold(s.sku)===fold(v.sku) && s.handle!==p.handle)) block('sku_other_handle')
      if (existing && existing.variants.filter(s=>matches(p,v,s)).length>1) block(v.sku?'ambiguous_existing_sku':'ambiguous_existing_options')
      if (v.qty!==null && (!Number.isInteger(v.qty) || v.qty<0 || v.qty>2147483647)) block('invalid_qty')
      if (v.grams!==null && (!Number.isInteger(v.grams) || v.grams<0 || v.grams>2147483647)) block('invalid_weight')
      if (v.prices.some(price=>! /^[0-9]{1,10}(?:\.[0-9]{1,2})?$/.test(price.amount))) block('invalid_price')
      const prior = existing?.variants.find(e=>matches(p,v,e))
      if (settings.currency && prior?.prices?.length && (!existing?.metadata?.myfy_import || prior.prices.some(price=>price.currency_code!==settings.currency || price.price_list_id || price.rules_count))) block('unowned_prices')
    }
    // Preserve existing identities: schema changes require a separate explicit migration.
    if (existing && JSON.stringify((existing.options??[]).map(o=>o.title).sort()) !== JSON.stringify(targetOptions(p).map(o=>o.name).sort())) block('option_schema_change')
    if (existing && targetOptions(p).some(o=>o.values.some(v=>!existing.options?.find(e=>e.title===o.name)?.values.some(e=>e.value===v)))) block('option_values_change')
    const reviewFlags = [...(p.variants.some(v=>!v.sku)?['missing_sku']:[]),'inventory_unverified','tax_unverified','fulfillment_unverified','shipping_unverified',...(!settings.currency?['currency_unconfirmed']:[]),...(p.images.length?['external_images']:[]),...(p.sourceStatus?['source_status_not_publication']:[]),...(Object.keys(p.unmapped).length?['unmapped_fields']:[])]
    const hash = createHash('sha256').update(JSON.stringify({version:IMPORTER_VERSION,format:parsed.format,digest:parsed.digest,product:p,settings})).digest('hex')
    const entry = {handle:p.handle,product:p,existing,hash,reviewFlags}
    plan.needsReview.push({handle:p.handle,reasons:reviewFlags})
    const same = existing?.metadata?.myfy_import?.content_hash === hash && (!settings.salesChannelId || existing.sales_channels.some(c=>c.id===settings.salesChannelId))
    plan[existing ? same ? 'unchanged':'update':'create'].push(entry)
  }
  // Whole batch fails closed, including otherwise-valid products.
  if (plan.blocked.length) { plan.create=[]; plan.update=[]; plan.unchanged=[] }
  return plan
}
// Missing columns preserve existing settings. Quantities remain metadata only.
function inventoryFields(raw:Record<string,string>, format:Parsed['format']): {manage_inventory?:boolean;allow_backorder?:boolean} {
  const tracker = format === 'shopify' ? raw['Variant Inventory Tracker'] : raw['Inventory Police']
  if (tracker === undefined) return {}
  if (format === 'catalog-v1' && !['1','2'].includes(tracker.trim())) return {}
  const tracked = format === 'shopify' ? !!tracker.trim() : tracker.trim() === '1'
  const policy = (format === 'shopify' ? raw['Variant Inventory Policy'] : raw['Inventory Police Type'])?.trim()
  const backorder = format === 'shopify' ? policy === 'continue' : policy === '1'
  const knownPolicy = format === 'shopify' ? ['continue','deny'].includes(policy ?? '') : ['1','2','3'].includes(policy ?? '')
  return {manage_inventory:tracked, ...(tracked && knownPolicy ? {allow_backorder:backorder} : {})}
}
export function productPayload(entry:Entry, parsed:Parsed, settings:Settings, importedAt:string) {
  const p=entry.product, old=entry.existing
  const metadata = { ...old?.metadata, ...(p.seoTitle.trim() ? {seo_title:p.seoTitle} : {}), ...(p.seoDescription.trim() ? {seo_description:p.seoDescription} : {}), myfy_import: {
    ...old?.metadata?.myfy_import,
    source_format:parsed.format,source_digest:parsed.digest,source_handle:p.handle,source_status:p.sourceStatus,
    imported_at:importedAt,importer_version:IMPORTER_VERSION,content_hash:entry.hash,review_flags:entry.reviewFlags,
    state:'needs_review',synthetic_default_option:p.options.length===0,currency_source:settings.currency?'cli-flag':null,currency:settings.currency??null,
    vendor:p.vendor,product_type:p.productType,tags:p.tags,unmapped:p.unmapped,images:p.images,source_rows:p.sourceRows,raw_rows:p.rawRows,
  } }
  return {
    ...(old?{id:old.id}:{}), handle:p.handle,title:p.title,description:p.description,status:'draft' as const,metadata,
    sales_channels:[...new Set([...(old?.sales_channels??[]).map(c=>c.id),...(settings.salesChannelId?[settings.salesChannelId]:[])])].map(id=>({id})),
    ...(!old?{options:targetOptions(p).map(o=>({title:o.name,values:o.values}))}:{}),
    ...(settings.attachImageUrls?{images:[...new Map([...p.images].sort((a,b)=>a.position-b.position).map(i=>[i.src,i])).values()].map(i=>({url:i.src,metadata:{alt:i.alt,source_position:i.position,source_url_sha256:createHash('sha256').update(i.src).digest('hex')}})),thumbnail:[...p.images].sort((a,b)=>a.position-b.position)[0]?.src}:{}),
    variants:p.variants.map(v=>{
      const prior=old?.variants.find(s=>matches(p,v,s))
      return { ...(prior?{id:prior.id}:{}),sku:v.sku || null,title:v.title,barcode:v.barcode||null,options:p.options.length?v.optionValues:{Title:'Default Title'},
        ...inventoryFields(v.raw, parsed.format),
        ...(v.grams!==null?{weight:v.grams}:{}),
        // Omitting prices on updates preserves prices owned by other workflows.
        ...(settings.currency?{prices:v.prices.map(price=>({amount:Number(price.amount),currency_code:settings.currency!}))}:{}),
        metadata:{...prior?.metadata,myfy_import:{option_values:p.options.length?v.optionValues:{Title:'Default Title'},raw_prices:v.prices,raw_qty:v.raw['Variant Inventory Qty']??v.raw['Variant Qty']??null,compare_at:v.compareAt,cost:v.cost,weight:v.weight,weight_unit:v.weightUnit,inventory_policy:v.inventoryPolicyRaw,fulfillment_service:v.fulfillmentServiceRaw,taxable:v.taxableRaw,requires_shipping:v.requiresShippingRaw,raw:v.raw,unmapped:v.unmapped,source_row:v.sourceRow}},
      }
    }),
  }
}
