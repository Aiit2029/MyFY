import { createHash } from 'node:crypto'
import { CATALOG_V1_HEADERS, CATALOG_V1_EXPLANATION } from './catalog-schema'
import { Format, Parsed, Product } from './model'
export const LIMITS = { bytes: 4 * 1024 * 1024, rows: 10000, products: 1000, variants: 100, columns: 256, text: 60000, description: 256 * 1024 }
const options = [1, 2, 3].flatMap(i => [`Option${i} Name`, `Option${i} Value`])
const variantFields = ['Variant SKU', 'Variant Price', 'Variant Compare At Price', 'Cost per item', 'Variant Inventory Qty', 'Variant Grams', 'Variant Weight Unit', 'Variant Barcode', ...options]
const groupFields = ['Title', 'Body (HTML)', 'Vendor', 'Type', 'Tags', 'SEO Title', 'SEO Description', 'Status']
const known = new Set(['Handle', ...groupFields, ...variantFields, 'Image Src', 'Image Position', 'Image Alt Text', 'Variant Image', 'Variant Inventory Tracker', 'Variant Inventory Policy'])
const incompatible = new Set(['URL handle', 'Product title', 'Description', 'Price', 'Compare-at price', 'SKU', 'Barcode', 'Inventory quantity', 'Inventory tracker', 'Weight value (grams)', 'Weight unit for display', 'Product image URL', 'Image URL', 'Image position', 'Image alt text', 'Variant image URL', 'Variant Weight', 'Option1 Linked To', 'Option2 Linked To', 'Option3 Linked To'])
const fold = (s: string) => s.toUpperCase().toLowerCase()
export { fold }
// Strict RFC-style CSV state machine, logical record coordinates (embedded newlines stay in cells).
function records(text: string): string[][] {
  const out: string[][] = []; let cells: string[] = [], value = '', state = 0
  const end = () => { cells.push(value); if (cells.length > 1 || value) out.push(cells); cells = []; value = ''; state = 0 }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (state === 2) { if (c === '"') state = 3; else value += c; continue }
    if (state === 3 && c === '"') { value += c; state = 2; continue }
    if (c === ',') { cells.push(value); value = ''; state = 0; continue }
    if (c === '\r' || c === '\n') { end(); if (c === '\r' && text[i + 1] === '\n') i++; continue }
    if (state === 3 || (c === '"' && state !== 0)) throw out.length + 1
    if (c === '"') state = 2; else { value += c; state = 1 }
  }
  if (state === 2) throw out.length + 1
  if (cells.length || value || state) end()
  return out
}
// Text output only; active containers suppressed, markup never reaches description.
export function plainHtml(html: string): string {
  const drop = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template', 'noscript'])
  const stack: string[] = []; let text = ''
  for (const token of html.match(/<!--[\s\S]*?(?:-->|$)|<[^>]*(?:>|$)|[^<]+/g) ?? []) {
    if (token.startsWith('<')) {
      const m = /^<\s*(\/?)\s*([a-z0-9]+)/i.exec(token); if (!m) continue
      const tag = m[2].toLowerCase()
      if (drop.has(tag)) { if (m[1]) { const n = stack.lastIndexOf(tag); if (n >= 0) stack.length = n } else if (!token.endsWith('/>')) stack.push(tag) }
      else if (!stack.length && /^(p|div|br|li|ul|ol|h[1-6]|tr|hr)$/.test(tag)) text += '\n'
    } else if (!stack.length) text += token
  }
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
  text = text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (!e.startsWith('#')) return entities[e] ?? all
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '\uFFFD'
  })
  return text.split(/\r?\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n')
}
function parse(buf: Buffer, format: Format): Parsed {
  const r: Parsed = { products: [], errors: [], warnings: [], rowCount: 0, digest: createHash('sha256').update(buf).digest('hex'), format }
  const issue = (row: number, column: string, code: string, message = code) => r.errors.push({ row, column, code, message })
  const warn = (row: number, column: string, code: string) => r.warnings.push({ row, column, code, message: code })
  if (buf.length > LIMITS.bytes) { issue(0, 'file', 'byte_limit'); return r }
  let rows: string[][]
  try { rows = records(new TextDecoder('utf-8', { fatal: true }).decode(buf)) } catch (e) { issue(typeof e === 'number' ? e : 0, 'file', typeof e === 'number' ? 'csv_quoting' : 'encoding'); return r }
  const headers = rows.shift() ?? []; const fec = format === 'catalog-v1'
  if (fec) {
    if (JSON.stringify(headers) !== JSON.stringify(CATALOG_V1_HEADERS)) issue(1, 'headers', 'catalog_v1_header')
    if (JSON.stringify(rows.shift()) !== JSON.stringify(CATALOG_V1_EXPLANATION)) issue(2, 'headers', 'catalog_v1_explanation')
  } else {
    if (headers.length > LIMITS.columns) issue(1, 'headers', 'column_limit')
    const seen = new Set<string>()
    for (const h of headers) {
      if (!h || h !== h.trim() || /[^\x20-\x7e]/.test(h) || incompatible.has(h) || [...known].some(k => fold(k) === fold(h) && k !== h)) issue(1, h, 'incompatible_header')
      if (seen.has(fold(h))) issue(1, h, 'duplicate_header'); seen.add(fold(h))
    }
    for (const h of ['Handle', 'Title', 'Variant Price']) if (!headers.includes(h)) issue(1, h, 'missing_header')
  }
  if (r.errors.length) return r
  const groups = new Map<string, Product>(), canonical = new Map<string, Record<string, string>>()
  const ids = new Map<string, string>(), handleIds = new Map<string, string>(), skus = new Set<string>()
  for (let i = 0; i < rows.length; i++) {
    const row = i + (fec ? 3 : 2); let cells = rows[i]; r.rowCount++
    if (r.rowCount > LIMITS.rows) { issue(row, 'file', 'row_limit'); break }
    if (fec && cells.length === 40 && cells[39] === '' && JSON.stringify(cells.slice(0,39).flatMap((v,j) => v.trim() ? [j] : [])) === '[0,1,18,19]') { cells = cells.slice(0,39); warn(row, 'csv', 'catalog_v1_image_trailing_empty') }
    if (cells.length !== headers.length) { issue(row, 'csv', 'cell_count'); continue }
    const raw = Object.fromEntries(headers.map((h,j) => [h,cells[j]]))
    const d: Record<string,string> = Object.fromEntries(headers.map((h,j) => [h,cells[j].trim()]))
    for (const [h,v] of Object.entries(raw)) if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)) issue(row,h,'control_character')
    if (fec) {
      for (const [from,to] of Object.entries({'Body（Html）':'Body (HTML)', 'Meta Title':'SEO Title','Meta Description':'SEO Description','Variant Cost Price':'Cost per item','Variant Qty':'Variant Inventory Qty'})) d[to] = d[from]
      if (d.id && !/^[0-9]{1,20}$/.test(d.id)) issue(row,'id','invalid_source_id')
      if (!d.Handle) { if (!d.Title && ids.has(d.id)) { d.Handle = ids.get(d.id)!; warn(row,'Handle','resolved_source_id') } else issue(row,'Handle','unknown_source_id') }
      if (d.id) {
        if ((ids.has(d.id) && ids.get(d.id) !== d.Handle) || (handleIds.has(d.Handle) && handleIds.get(d.Handle) !== d.id)) issue(row,'id','source_id_conflict')
        ids.set(d.id,d.Handle); handleIds.set(d.Handle,d.id)
      }
      for (const h of ['Status','Variant Type']) if (d[h] && !['1','2'].includes(d[h])) issue(row,h,'invalid_enum')
    }
    const handle = d.Handle
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle) || handle.length > 255) { issue(row,'Handle','invalid_handle'); continue }
    const first = !groups.has(handle)
    if (first) {
      if (groups.size >= LIMITS.products) { issue(row,'Handle','product_limit'); break }
      const names = [1,2,3].map(n => d[`Option${n} Name`] || '')
      if (new Set(names.filter(Boolean).map(fold)).size !== names.filter(Boolean).length || names.some((n,j) => j && n && !names[j-1])) issue(row,'options','invalid_options')
      if (!d.Title) issue(row,'Title','missing_title')
      groups.set(handle, { handle,title:'',seoTitle:'',seoDescription:'',description:'',vendor:'',productType:'',tags:[],sourceStatus:'',options:names.filter(Boolean).map(name => ({name,values:[]})),variants:[],images:[],unmapped:{},sourceRows:[],rawRows:[] })
      canonical.set(handle,Object.create(null))
    }
    const p = groups.get(handle)!, canon = canonical.get(handle)!
    p.sourceRows.push(row); p.rawRows.push({row,cells:raw})
    for (const h of [...groupFields,...(fec ? ['Variant Type'] : [])]) {
      const v = d[h]; if (!v) continue
      if (canon[h] && canon[h] !== v) issue(row,h,'conflicting_product_value'); else canon[h] = v
    }
    p.title = canon.Title || ''; p.description = canon['Body (HTML)'] || ''; p.vendor = canon.Vendor || ''; p.productType = canon.Type || ''; p.sourceStatus = canon.Status || ''
    p.seoTitle = canon['SEO Title'] || ''; p.seoDescription = canon['SEO Description'] || ''
    p.tags = fec ? [] : [...new Set((canon.Tags || '').split(',').map(v=>v.trim()).filter(Boolean))]
    if (!fec && p.sourceStatus && !['active','draft','archived'].includes(p.sourceStatus)) issue(row,'Status','invalid_enum')
    const limit = (v: string, n: number, h: string) => { if ([...v].length > n) issue(row,h,'text_limit') }
    limit(p.title,255,'Title'); limit(p.vendor,64,'Vendor'); limit(p.sourceStatus,16,'Status'); limit(canon['SEO Title'] || '',255,'SEO Title')
    if (Buffer.byteLength(p.description)>LIMITS.description) issue(row,'Body (HTML)','text_limit')
    for (const v of [canon['SEO Description'] || '',JSON.stringify(p.tags)]) if (Buffer.byteLength(v) > LIMITS.text) issue(row,'text','text_limit')
    const unmapped = Object.fromEntries(Object.entries(raw).filter(([h]) => !known.has(h)))
    for (const [h,v] of Object.entries(unmapped)) if (v) { Object.defineProperty(p.unmapped,h,{value:v,enumerable:true,writable:true,configurable:true}); warn(row,h,'unmapped_preserved') }
    const isVariant = first || variantFields.some(h => d[h]) || !!d['Variant Image'] || (fec && !!d['Variant Weight'])
    const money = (h: string, required = false) => {
      const v = d[h] || ''; if ((required && !v) || (v && (!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(v) || v.split('.')[0].length > 10))) issue(row,h,'invalid_price')
      return v
    }
    const integer = (h: string, min = 0) => { const v = d[h] || ''; if (!v) return null; if (!/^[0-9]{1,10}$/.test(v) || +v < min || +v > 2147483647) { issue(row,h,'invalid_integer'); return null } return +v }
    if (isVariant) {
      if (p.variants.length >= LIMITS.variants) { issue(row,'variants','variant_limit'); continue }
      const values: Record<string,string> = Object.create(null)
      for (let j=1;j<=3;j++) {
        const name = p.options[j-1]?.name || '', v = d[`Option${j} Value`] || '', current = d[`Option${j} Name`] || ''
        if ((current && current !== name) || !!name !== !!v) issue(row,'options','option_mismatch')
        limit(name,64,'options'); limit(v,64,'options')
        if (/[\x00-\x1f\x7f]/.test(name+v)) issue(row,'options','identity_control')
        if (name) { values[name] = v; if (!p.options[j-1].values.includes(v)) p.options[j-1].values.push(v) }
      }
      if (p.variants.some(v => JSON.stringify(Object.values(v.optionValues).map(fold)) === JSON.stringify(Object.values(values).map(fold)))) issue(row,'options','duplicate_options')
      const sku = d['Variant SKU'] || ''; if (/[\x00-\x1f\x7f]/.test(sku+(d['Variant Barcode'] || ''))) issue(row,'Variant SKU','identity_control'); limit(sku,64,'Variant SKU'); limit(d['Variant Barcode'] || '',64,'Variant Barcode')
      if (sku && skus.has(fold(sku))) issue(row,'Variant SKU','duplicate_sku'); if (sku) skus.add(fold(sku))
      const price = money('Variant Price',true), compareAt = money('Variant Compare At Price'), cost = money('Cost per item')
      const qty = integer('Variant Inventory Qty'), grams = integer('Variant Grams'), unit = d['Variant Weight Unit'] || ''
      const factors = { g: 1000000000n, kg: 1000000000000n, oz: 28349523125n, lb: 453592370000n }
      if (unit && !(unit in factors)) issue(row,'Variant Weight Unit','invalid_weight_unit')
      let weight: string | null = null
      if (grams !== null && unit in factors) {
        const divisor: bigint = factors[unit]; const numerator = BigInt(grams)*100000000000n
        const cents = (numerator * 2n + divisor) / (divisor * 2n)
        weight = `${cents/100n}.${(cents%100n).toString().padStart(2,'0')}`
        if (cents > 9999999999n) issue(row,'Variant Grams','weight_capacity')
        if (numerator % divisor) warn(row,'Variant Grams','weight_rounded')
      }
      if (fec) {
        for (const h of ['Variant Price','Variant Qty','Variant Grams','Variant Weight','Variant Weight Unit']) if (!d[h]) issue(row,h,'required_source_value')
        if (!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(d['Variant Weight']) || d['Variant Weight'].length > 11 || +d['Variant Weight'] > 99999999.99) issue(row,'Variant Weight','invalid_weight')
        else if (weight !== null && +weight !== +d['Variant Weight']) issue(row,'Variant Weight','weight_conflict')
      }
      const title = Object.values(values).join(' / ') || 'Default Title'; limit(title,255,'variant.title')
      p.variants.push({sku,barcode:d['Variant Barcode'] || '',title,optionValues:values,prices:[{amount:price,currencyRaw:null}],compareAt,cost,qty,grams,weight,weightUnit:unit,inventoryPolicyRaw:d['Variant Inventory Policy'] || d['Inventory Police Type'] || '',fulfillmentServiceRaw:d['Variant Fulfillment Service'] || '',taxableRaw:d['Variant Taxable'] || '',requiresShippingRaw:d['Variant Requires Shipping'] || '',sourceRow:row,raw,unmapped})
    } else if (!d['Image Src']) issue(row,'row','empty_continuation')
    if (!d['Image Src'] && (d['Image Position'] || d['Image Alt Text'])) {
      if (isVariant && d['Image Position'] && !d['Image Alt Text'] && !d['Variant Image']) { integer('Image Position',1); warn(row,'Image Position','orphan_position_ignored') }
      else issue(row,'Image Src','image_source_required')
    }
    for (const h of ['Image Src','Variant Image']) {
      const src = d[h]; if (!src) continue
      try { const u = new URL(src); if (!['http:','https:'].includes(u.protocol) || !u.hostname || u.username || u.password || /[\s\\]/.test(raw[h]) || src.length>2048) throw 0 } catch { issue(row,h,'invalid_image_url'); continue }
      const variantPosition = h === 'Variant Image' ? p.variants.length : null
      if (variantPosition !== null && !isVariant) { issue(row,h,'variant_image_without_variant'); continue }
      const position = variantPosition ?? integer('Image Position',1) ?? p.images.filter(v=>v.variantPosition===null).length+1
      const alt = h === 'Image Src' ? d['Image Alt Text'] || '' : ''; limit(alt,255,'Image Alt Text')
      const existing = p.images.find(v=>v.src===src && v.variantPosition===variantPosition)
      if (existing) { if (existing.alt !== alt || (d['Image Position'] && existing.position!==position)) issue(row,h,'image_conflict'); continue }
      if (variantPosition===null && p.images.some(v=>v.variantPosition===null && v.position===position)) issue(row,h,'duplicate_image_position')
      p.images.push({src,position,alt,variantPosition})
    }
  }
  for (const p of groups.values()) {
    if (fec && canonical.get(p.handle)!['Variant Type'] === '1' && p.variants.length!==1) issue(p.sourceRows[0],'Variant Type','single_variant_conflict')
    if (Buffer.byteLength(JSON.stringify(p.options)) > LIMITS.text) issue(p.sourceRows[0],'options','text_limit')
  }
  if (!r.rowCount) issue(fec?3:2,'file','empty_import')
  r.products = [...groups.values()]
  return r
}
export const parseShopifyCsv = (buf: Buffer) => parse(buf,'shopify')
export const parseCatalogV1Csv = (buf: Buffer) => parse(buf,'catalog-v1')
