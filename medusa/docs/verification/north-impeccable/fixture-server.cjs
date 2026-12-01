const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const folder = path.join(__dirname, 'fixture')
const origin = 'http://127.0.0.1:4819'
const viewer = 'http://127.0.0.1:4818'
const read = name => JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'))
const map = read('media-map.json')
const media = new Map(Object.values(map).filter(entry => /^[\da-f]{24}\.(?:jpe?g|webp|avif|gif|png)$/i.test(entry.file)).map(entry => [entry.file, entry]))
const catalog = read('catalog.json')
const prices = read('verified-prices.json')
if (catalog.products.length !== prices.matched_products) throw Error('Unverified public price snapshot')

function localImage(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('https://cdn.shopify.com/s/files/1/0704/2534/6105/files/')) return raw
  const cached = map[new URL(raw).pathname]
  return cached && fs.existsSync(path.join(folder, 'media', cached.file)) ? `${origin}/static/${cached.file}` : raw
}
const products = JSON.parse(JSON.stringify(catalog.products), (key, value) => localImage(value))
const country = {id:'preview_country_us', iso_2:'us', iso_3:'usa', name:'UNITED STATES', display_name:'United States'}
const region = {id:'preview_region_us', name:'United States', currency_code:'usd', countries:[country], metadata:{}}

function reply(response, status, data) {
  response.writeHead(status, {'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff'})
  response.end(JSON.stringify(data))
}

function createFixture() {
  return http.createServer((request, response) => {
    if (request.headers.host !== '127.0.0.1:4819' || !request.url?.startsWith('/') || request.url.startsWith('//')) return reply(response,400,{error:'Local fixture only'})
    if (request.headers.origin && request.headers.origin !== viewer) return reply(response,403,{error:'Preview origin only'})
    if (request.headers.origin === viewer) {
      response.setHeader('Access-Control-Allow-Origin',viewer)
      response.setHeader('Access-Control-Allow-Credentials','true')
      response.setHeader('Vary','Origin')
    }
    if (request.method === 'OPTIONS' && request.headers.origin === viewer && request.headers['access-control-request-method'] === 'GET') {
      response.writeHead(204, {'Access-Control-Allow-Methods':'GET', 'Access-Control-Allow-Headers':'content-type,x-publishable-api-key,x-medusa-locale,accept,x-medusa-access-token','Access-Control-Max-Age':'900'})
      return response.end()
    }
    if (request.method !== 'GET') return reply(response,405,{error:'Read-only local fixture'})
    const url = new URL(request.url, origin)
    const {pathname,searchParams:query} = url
    if (pathname.startsWith('/static/')) {
      const item = media.get(pathname.slice('/static/'.length))
      if (!item || !fs.existsSync(path.join(folder,'media',item.file))) return reply(response,404,{error:'Image not cached'})
      response.writeHead(200, {'content-type':item.mime,'content-length':item.bytes,'cache-control':'public, max-age=86400, immutable','x-content-type-options':'nosniff'})
      return fs.createReadStream(path.join(folder,'media',item.file)).on('error',()=>response.destroy()).pipe(response)
    }
    if (pathname === '/store/regions') return reply(response,200,{regions:[region],count:1})
    if (pathname === `/store/regions/${region.id}`) return reply(response,200,{region})
    if (pathname === '/store/locales') return reply(response,200,{locales:[],count:0})
    if (pathname === '/store/collections') return reply(response,200,{collections:[],count:0})
    if (pathname === '/store/product-categories') return reply(response,200,{product_categories:[],count:0})
    if (pathname === '/store/product-options') return reply(response,200,{product_options:[],count:0})
    if (pathname !== '/store/products') return reply(response,404,{error:'Not part of the public catalog fixture'})
    const handles = [...query.getAll('handle'),...query.getAll('handle[]')].filter(Boolean)
    const search = (query.get('q') || '').toLowerCase()
    let matches = products.filter(product => (!handles.length || handles.includes(product.handle)) && (!search || product.title.toLowerCase().includes(search) || product.handle.includes(search)))
    const order = query.get('order')
    if (order === 'title') matches.sort((left,right)=>left.title.localeCompare(right.title))
    if (order === 'id') matches.sort((left,right)=>left.id.localeCompare(right.id))
    if (order === '-created_at') matches.sort((left,right)=>right.created_at.localeCompare(left.created_at))
    const count = matches.length
    const offset = Math.max(0, Math.min(parseInt(query.get('offset'),10) || 0, count))
    const limit = Math.min(100, Math.max(1, parseInt(query.get('limit'),10) || 12))
    matches = matches.slice(offset,offset+limit)
    const fields = query.get('fields') || ''
    if (!handles.length && !fields.includes('inventory_quantity')) matches = matches.map(product => ({id:product.id,title:product.title,handle:product.handle,thumbnail:product.thumbnail,created_at:product.created_at,images:product.images,...(fields.includes('options') ? {options:product.options} : {}), variants:product.variants.map(variant => ({id:variant.id,calculated_price:variant.calculated_price}))}))
    return reply(response,200,{products:matches,count,offset,limit})
  })
}

module.exports = {createFixture}
if (require.main === module) createFixture().listen(4819,'127.0.0.1',()=>console.log('Local read-only public catalog: 127.0.0.1:4819'))
