const origin = 'http://127.0.0.1:4818'
const backend = 'http://127.0.0.1:4819'
const catalog = require('./fixture/catalog.json')
const details = new Set(catalog.public_pages)
const information = new Set(['about','contact','faq','payment-method','privacy','returns','shipping','terms','warranty','search'].map(name=>`/us/${name}`))

function browsable(pathname) {
  return pathname === '/' || pathname === '/us' || pathname === '/us/store' || pathname === '/us/cart' || details.has(pathname) || information.has(pathname)
}

function staticAsset(pathname) {
  let decoded
  try { decoded = decodeURIComponent(pathname) } catch { return false }
  if (decoded.split('/').some(segment => segment === '.' || segment === '..')) return false
  return decoded === '/favicon.ico' || /^\/(?:_next\/static\/|themes\/forlz-north\/|images\/|fonts\/)[\w./()[\]-]+\.(?:css|js|woff2?|ttf|otf|jpg|jpeg|png|avif|webp|svg|ico)$/i.test(decoded)
}

function authorize(request) {
  if (request.headers.host !== '127.0.0.1:4818' || !request.url?.startsWith('/') || request.url.startsWith('//') || request.url.includes('\\')) return 400
  if (!['GET','HEAD'].includes(request.method)) return 405
  if (request.headers['next-action'] || request.headers.authorization || request.headers['proxy-authorization']) return 403
  const url = new URL(request.url, origin)
  if (url.pathname === '/us/cart' && (request.method !== 'GET' || /(?:^|;\s*)_medusa_(?:cart_id|jwt)=/.test(request.headers.cookie || '') || [...url.searchParams.keys()].some(key => key !== '_rsc'))) return 403
  return url.origin === origin && (browsable(url.pathname) || staticAsset(url.pathname)) ? 200 : 404
}

const policy = "default-src 'self'; base-uri 'none'; object-src 'none'; frame-src 'none'; form-action 'self'; frame-ancestors 'none'; worker-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: http://127.0.0.1:4819/static/ https://cdn.shopify.com/s/files/1/0704/2534/6105/files/; connect-src 'self' http://127.0.0.1:4819"

module.exports = {origin, backend, browsable, staticAsset, authorize, policy}
