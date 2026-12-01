const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {chromium,devices} = require(path.resolve(__dirname,'../../../storefront/node_modules/playwright'))
const {origin,backend,browsable,staticAsset} = require('./preview-policy.cjs')
const {verifyFamilies} = require('./expected-families.cjs')
const catalog = require('./fixture/catalog.json')
const known = require('./fixture/media-map.json')
const prices = require('./fixture/verified-prices.json').displayed_from_prices
const slug = catalog.public_pages.find(route=>route.includes('danish-design-pendant-light'))
const publicSources = new Set(catalog.products.flatMap(product => product.images.map(image=>new URL(image.url).pathname)))
const positions = []
const anomalies = []
const snapshots = {}

async function routeReadOnly(route) {
  const request = route.request()
  const url = new URL(request.url())
  if (request.method() !== 'GET') return route.abort()
  if (url.origin === origin && (browsable(url.pathname) || staticAsset(url.pathname)) || url.origin === backend && (/^\/static\/[a-f0-9]{24}\.\w+$/.test(url.pathname) || url.pathname === '/store/product-options')) return route.continue()
  if (request.resourceType() === 'image' && url.origin === 'https://cdn.shopify.com' && publicSources.has(url.pathname) && known[url.pathname]) {
    const item = known[url.pathname]
    return route.fulfill({path:path.join(__dirname,'fixture','media',item.file),contentType:item.mime})
  }
  return route.abort()
}

async function measure(page,view,position) {
  const captured = await page.evaluate(() => {
    const selectors = {concierge:'[data-testid="ai-assistant-toggle"]',add:'[data-testid="add-product-button"]',alipay:'[data-testid="buy-now-button"], [data-testid="buy-now-express"]',bar:'[data-testid="mobile-actions"]',mobileAdd:'[data-testid="mobile-cart-button"]'}
    const rect = element => {if(!element)return null;const box=element.getBoundingClientRect();if(!box.width || !box.height)return null;return {x:Math.round(box.x),y:Math.round(box.y),w:Math.round(box.width),h:Math.round(box.height)}}
    const nodes = Object.fromEntries(Object.entries(selectors).map(([key,selector])=>[key,document.querySelector(selector)]))
    nodes.alipay ??= [...document.querySelectorAll('button')].find(button=>button.textContent.includes('Buy Now') && button.textContent.includes('Alipay'))
    const boxes = Object.fromEntries(Object.entries(nodes).map(([name,element])=>[name,rect(element)]))
    const area = (one,two) => one && two ? Math.max(0,Math.min(innerWidth,one.x+one.w,two.x+two.w)-Math.max(0,one.x,two.x))*Math.max(0,Math.min(innerHeight,one.y+one.h,two.y+two.h)-Math.max(0,one.y,two.y)) : 0
    const overlaps = Object.fromEntries(Object.entries(boxes).filter(([key])=>key!=='concierge').map(([key,box])=>[key,area(boxes.concierge,box)]))
    const hits = Object.fromEntries(Object.entries(nodes).filter(([key])=>['add','alipay','mobileAdd'].includes(key)).map(([key,node])=>{const box=boxes[key]; if(!node||!box)return [key,null];const centerX=Math.round(box.x+box.w/2),centerY=Math.round(box.y+box.h/2),hit=document.elementFromPoint(centerX,centerY);return [key,{text:node.innerText.trim(),center:[centerX,centerY],hitOwn:hit ? node.contains(hit) : null,hit:hit?.closest('[data-testid]')?.getAttribute('data-testid') || null}]}))
    const broken = [...document.images].filter(image=>{const box=image.getBoundingClientRect();return box.width>25 && box.height>0 && box.left<innerWidth && box.right>0 && box.top<innerHeight && box.bottom>0 && !image.naturalWidth}).map(image=>({url:image.currentSrc || image.src,width:Math.round(image.getBoundingClientRect().width),x:Math.round(image.getBoundingClientRect().x),y:Math.round(image.getBoundingClientRect().y)}))
    return {scroll:scrollY,viewport:[innerWidth,innerHeight],boxes,overlaps,hits,broken}
  })
  positions.push({view,position,...captured})
  if (captured.broken.length) anomalies.push(...captured.broken)
  console.log('OVERLAY',view,position,captured.scroll,JSON.stringify(captured.boxes),JSON.stringify(captured.overlaps),'unloaded-on-screen:',captured.broken.length)
}

async function run() {
  const browser = await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']})
  try {
    for (const [view,width,height] of [['desktop',1440,900],['mobile',390,844],['narrow',320,740]]) {
      const context = await browser.newContext({...(view!=='desktop'?devices['Pixel 7']:{}),viewport:{width,height},screen:{width,height},deviceScaleFactor:1,serviceWorkers:'block',locale:'en-US'})
      await context.route('**/*',routeReadOnly)
      const page=await context.newPage()
      await page.goto(origin+slug,{waitUntil:'domcontentloaded'})
      await page.getByTestId('add-product-button').waitFor({state:'attached'})
      await page.waitForLoadState('networkidle',{timeout:9000}).catch(()=>{})
      await page.evaluate(()=>window.scrollTo(0,0))
      await measure(page,view,'top')
      const buy=page.getByTestId('add-product-button')
      for(const [label,pct] of [['lower-edge',0.91],['center',0.48],['top-edge',0.08]]) {
        await buy.evaluate((element,pct)=>window.scrollTo(0,window.scrollY+element.getBoundingClientRect().top-innerHeight*pct),pct)
        await page.waitForTimeout(350)
        await measure(page,view,label)
      }
      if (process.argv.includes('--overlap') || view==='narrow') {await context.close();continue}
      const size = page.getByRole('group',{name:'Size',exact:true}).first()
      const before = await size.locator('input:checked').inputValue()
      const next = await size.locator('input:not(:checked)').first().inputValue()
      await size.getByText(next,{exact:true}).click()
      await page.waitForFunction(value=>[...document.querySelectorAll('fieldset input:checked')].some(radio=>radio.value===value),next)
      const picked = await size.locator('input:checked').inputValue()
      const expectedIds = catalog.products[0].variants.filter(variant => variant.options.some(option=>option.value===next)).map(variant=>variant.id)
      await page.waitForURL(url=>expectedIds.includes(url.searchParams.get('v_id')), {timeout:8000})
      const variant = catalog.products[0].variants.find(entry=>entry.id===new URL(page.url()).searchParams.get('v_id'))
      snapshots[view] = {size:{before,after:picked,variantQuery:!!variant}}
      assert.notEqual(picked,before)
      const price = await page.locator('[data-testid="product-price"]').first().textContent({timeout:4000}).catch(()=>null)
      snapshots[view].size.visiblePrice = price
      await page.goto(origin+'/us',{waitUntil:'domcontentloaded'})
      const links = await page.getByRole('navigation',{name:'Shop by fixture type'}).locator('a').evaluateAll(n=>n.map(a=>({label:a.innerText,href:a.getAttribute('href')})))
      const families=[]
      for(const link of links){
        await page.goto(origin+'/us',{waitUntil:'domcontentloaded'})
        await page.getByRole('navigation',{name:'Shop by fixture type'}).locator(`a[href="${link.href}"]`).click()
        await page.waitForURL(url=>url.searchParams.get('category')===new URL(link.href,origin).searchParams.get('category'))
        await page.getByTestId('product-wrapper').first().waitFor()
        const cards=await page.getByTestId('product-wrapper').evaluateAll(items=>items.map(card=>({label:card.innerText,handle:card.closest('a').getAttribute('href').split('/').pop()})))
        const values=cards.map(card=>{const amount=Number(card.label.match(/\$([\d,.]+)/)?.[1].replaceAll(',',''));assert.equal(amount,prices[card.handle]);return amount})
        families.push({route:new URL(page.url()).pathname+new URL(page.url()).search,products:cards.map(card=>card.handle),prices:values})
        if (new URL(page.url()).searchParams.get('category') === 'table') {
          const grid = page.getByTestId('products-list')
          await grid.evaluate(element=>window.scrollTo(0,window.scrollY+element.getBoundingClientRect().top-120))
          await page.waitForFunction(()=>[...document.querySelectorAll('[data-testid="product-wrapper"] img')].every(image=>image.complete&&image.naturalWidth>0),null,{timeout:6000})
          await page.screenshot({path:path.join(__dirname,`after-table-${view}.png`),animations:'disabled',scale:'css'})
        }
      }
      verifyFamilies(families)
      snapshots[view].families=families
      await page.locator('header a[href="/us/search"]').click()
      await page.waitForURL(url=>url.pathname==='/us/search' && !url.searchParams.has('q'))
      await page.waitForLoadState('networkidle',{timeout:7000}).catch(()=>{})
      await page.getByRole('searchbox').fill('Torvella')
      assert.equal(await page.getByRole('searchbox').inputValue(),'Torvella')
      await page.getByRole('search').getByRole('button',{name:'Search'}).click()
      await page.waitForURL(url=>url.pathname==='/us/search' && url.searchParams.get('q')==='Torvella')
      await page.getByTestId('product-wrapper').first().waitFor()
      snapshots[view].search = {route:'/us/search?q=Torvella',result:await page.getByTestId('product-wrapper').first().innerText()}
      assert.match(snapshots[view].search.result,/Torvella/)
      await page.locator('header a[href="/us/cart"]').first().click()
      await page.getByTestId('empty-cart-message').waitFor()
      snapshots[view].emptyCart = (await page.getByTestId('empty-cart-message').innerText()).replace(/\s+/g,' ')
      await context.close()
    }
  } finally {
    fs.writeFileSync(path.join(__dirname,process.argv.includes('--overlap')?'pdp-geometry.json':'interaction-checks.json'),JSON.stringify({time:new Date().toISOString(),positions,snapshots,anomalies},null,2))
    await browser.close()
  }
}
run().catch(error=>{console.error(error.message);process.exitCode=1})
