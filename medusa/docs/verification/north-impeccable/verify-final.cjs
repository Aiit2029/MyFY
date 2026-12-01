const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {verifyFamilies} = require('./expected-families.cjs')
const root = __dirname
const read = name => fs.readFileSync(path.join(root,name))
const json = name => JSON.parse(read(name))
const hash = data => crypto.createHash('sha256').update(data).digest('hex')
const candidate = read('.runtime/active-candidate.txt').toString().trim()
const buildId = read(`.runtime/${candidate}/.next/BUILD_ID`).toString().trim()
const buildTime = fs.statSync(path.join(root,`.runtime/${candidate}/.next/BUILD_ID`)).mtimeMs
const manifest = json(`.runtime/${candidate}/source-manifest.json`)
const evidence = {verifiedAt:new Date().toISOString(),candidate,buildId,bundler:'Turbopack',sourcesChecked:0,previews:[],captures:[],screens:[],prices:0,photos:0}
const checks = async () => {
  assert.ok(read('final-build.log').includes('(Turbopack)'))
  assert.ok(read('final-preview.log').includes(buildId))
  for (const item of manifest.files) {
    const current = fs.readFileSync(path.resolve(root,'../../../storefront',item.file))
    assert.equal(hash(current),item.sha256,`Source changed since build: ${item.file}`)
    evidence.sourcesChecked++
  }
  for (const name of fs.readdirSync(root).filter(name=>/^after-.*\.png$/.test(name)).sort()) {
    const bytes = read(name)
    assert.ok(fs.statSync(path.join(root,name)).mtimeMs > buildTime)
    assert.equal(bytes.subarray(1,4).toString(),'PNG')
    evidence.screens.push({file:name,width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),sha256:hash(bytes)})
  }
  assert.equal(evidence.screens.length,14)
  for (const name of fs.readdirSync(root).filter(name=>/^after-.*\.json$/.test(name)).sort()) {
    const capture=json(name)
    assert.ok(Date.parse(capture.captured)>buildTime)
    assert.equal(capture.viewport[0],capture.width)
    assert.equal(capture.network.errors.length+capture.network.bad.length,0)
    const visibleMissing=capture.images.filter(image=>{const [left,top,width,height]=image.box;return width>0&&height>0&&left<capture.width&&left+width>0&&top<capture.viewport[1]&&top+height>0&&!image.loaded})
    assert.equal(visibleMissing.length,0)
    if(capture.shell){assert.equal(capture.shell.visibleBrands,1);assert.equal(capture.shell.cartTextLines,1);assert.equal(capture.shell.largestUtilityOverlap,0);assert.equal(capture.shell.utilityCount,4);assert.equal(capture.shell.policyLinks.filter(link=>link.visible).length,5)}
    if(capture.shell && capture.width < 500){assert.ok(capture.shell.menuOpened&&capture.shell.escapeClosed&&capture.shell.dialogOpened&&capture.shell.focusInDialog&&capture.shell.dialogEscapeClosed&&capture.shell.dialogFocusReturned)}
    if(capture.gallery)assert.equal(capture.gallery.previousRestored,true)
    evidence.captures.push({file:name,viewport:capture.viewport,overflowPx:capture.width-capture.viewport[0],visibleMissing:visibleMissing.length,unhandledPageErrors:capture.network.errors.length,failedAllowedRequests:capture.network.bad.length})
  }
  assert.equal(evidence.captures.length,7)
  const interactions=json('interaction-checks.json')
  assert.ok(Date.parse(interactions.time)>buildTime)
  evidence.families = {}
  for(const view of ['desktop','mobile']){const check=interactions.snapshots[view];assert.match(check.emptyCart,/don't have anything in your cart/);assert.match(check.search.result,/150\.00/);assert.equal(check.size.visiblePrice,'$204.20');assert.ok(check.size.variantQuery);verifyFamilies(check.families);evidence.families[view]=check.families}
  const geometry=json('pdp-geometry.json')
  assert.equal(geometry.positions.length,12)
  assert.ok(Date.parse(geometry.time)>buildTime)
  evidence.largestBuyAreaOverlapPx=Math.max(...geometry.positions.flatMap(position=>Object.values(position.overlaps)))
  assert.equal(evidence.largestBuyAreaOverlapPx,0)
  const catalog=json('fixture/catalog.json');const prices=json('fixture/verified-prices.json')
  for(const product of catalog.products){assert.equal(Math.min(...product.variants.map(variant=>variant.calculated_price.calculated_amount)),prices.displayed_from_prices[product.handle]);evidence.prices++}
  for(const item of Object.values(json('fixture/media-map.json'))){assert.equal(hash(read(`fixture/media/${item.file}`)),item.sha256);evidence.photos++}
  for(const route of ['/us','/us/store',catalog.public_pages[0]]){const response=await fetch('http://127.0.0.1:4818'+route,{redirect:'manual'});assert.equal(response.status,200);assert.ok(response.headers.get('content-security-policy'));assert.ok((await response.text()).includes('Forlz North'));evidence.previews.push({route,status:response.status})}
  fs.writeFileSync(path.join(root,'FINAL-EVIDENCE.json'),JSON.stringify(evidence,null,2))
  console.log(`Confirmed ${candidate}: ${evidence.sourcesChecked} source hashes, ${evidence.screens.length} final PNGs, ${evidence.captures.length} viewport checks, ${evidence.prices} displayed prices, ${evidence.photos} photo hashes, ${evidence.previews.length} active HTTP 200 pages. Max purchase overlap ${evidence.largestBuyAreaOverlapPx} px².`)
}
checks().catch(error=>{console.error(error.message);process.exitCode=1})
