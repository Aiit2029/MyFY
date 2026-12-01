const fs = require('node:fs')
const path = require('node:path')
const { chromium, devices } = require(path.resolve(__dirname, '../../../storefront/node_modules/playwright'))

const live = 'https://north.forlz.com'
const fixture = 'http://127.0.0.1:4819'
const local = 'http://127.0.0.1:4818'
const candidate = process.argv.includes('--candidate')
const origin = candidate ? local : live
const cache = candidate ? require('./fixture/media-map.json') : {}
const flagship = 'danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room'
const pages = candidate ? [['home', '/us'], ['catalog', '/us/store'], ['product', `/us/products/${flagship}`]] : [['home', '/us']]
const views = [['desktop', {width:1440, height:900}], ['mobile', {width:390, height:844}]]
if (candidate) views.push(['narrow',{width:320,height:740}])
const prefix = candidate ? 'after' : 'before'
const publicMedia = url => url.origin === 'https://cdn.shopify.com' && /^\/s\/files\/1\/0704\/2534\/6105\/files\/[^/]+\.(?:avif|webp|jpg|jpeg|png)$/i.test(url.pathname)
const assets = url => /^\/(?:_next\/static\/|themes\/forlz-north\/|images\/|fonts\/)/.test(url.pathname) && /\.(?:css|js|woff2?|ttf|otf|jpg|jpeg|png|avif|webp|svg|ico)$/i.test(url.pathname)
const navigation = url => pages.some(([, route]) => url.pathname === route)
const allowed = (request, url) => request.method() === 'GET' && ((url.origin === origin && ((navigation(url) && (!url.search || candidate && [...url.searchParams.keys()].every(key => ['_rsc','v_id'].includes(key)))) || assets(url) || url.pathname === '/favicon.ico')) || (request.resourceType() === 'image' && publicMedia(url)) || (candidate && url.origin === fixture && (/^\/static\/[a-f0-9]{24}\.\w+$/.test(url.pathname) || url.pathname === '/store/product-options')))

async function run() {
  const browser = await chromium.launch({ channel:'chrome', headless:true, args:['--disable-background-networking', '--disable-component-update'] })
  try {
    for (const [view, viewport] of views) {
      const context = await browser.newContext({ ...(view !== 'desktop' ? devices['Pixel 7'] : {}), viewport, screen:viewport, deviceScaleFactor:1, serviceWorkers:'block', locale:'en-US', timezoneId:'America/New_York' })
      try {
        for (const [name, route] of pages) {
          if (view === 'narrow' && name !== 'home') continue
          const stats = { completed:{}, blocked:{}, bad:[], errors:[] }
          const count = (group, key) => { group[key] = (group[key] || 0) + 1 }
          const page = await context.newPage()
          await page.route('**/*', async interception => {
            const request = interception.request()
            const url = new URL(request.url())
            if (!allowed(request, url)) {
              count(stats.blocked, `${request.method()} ${request.resourceType()}`)
              return interception.abort().catch(()=>{})
            }
            if (candidate && publicMedia(url)) {
              const file = cache[url.pathname]
              if (file && fs.existsSync(path.join(__dirname,'fixture','media',file.file))) {
                count(stats.completed, 'GET archived public photo (disk) 200')
                return interception.fulfill({status:200,contentType:file.mime,path:path.join(__dirname,'fixture','media',file.file)}).catch(()=>{})
              }
              count(stats.blocked,'uncached public image (no external request)')
              return interception.abort().catch(()=>{})
            }
            try {
              const headers = {...request.headers()}
              for (const key of ['cookie','authorization','x-publishable-api-key','proxy-authorization']) delete headers[key]
              const response = await interception.fetch({ headers, maxRedirects:0, timeout:40000 })
              if (response.status() >= 300 && response.status() < 400) {
                stats.bad.push([url.pathname, response.status(), 'redirect blocked'])
                await interception.abort()
              } else {
                count(stats.completed, `GET ${url.hostname} ${response.status()}`)
                if (!response.ok()) stats.bad.push([url.pathname, response.status()])
                await interception.fulfill({response})
              }
              await response.dispose()
            } catch (error) {
              stats.bad.push([url.pathname, String(error).split('\n')[0].slice(0,150)])
              await interception.abort().catch(()=>{})
            }
          })
          await page.routeWebSocket('**/*', socket => socket.close())
          page.on('pageerror', error => stats.errors.push(error.message.slice(0,160)))
          const response = await page.goto(origin + route, {waitUntil:'domcontentloaded', timeout:75000})
          if (response?.status() !== 200) throw Error(`Unexpected status ${response?.status()} for ${route}`)
          await page.locator('h1').first().waitFor({timeout:30000})
          await page.waitForFunction(() => [...document.images].filter(image => { const bounds=image.getBoundingClientRect();return bounds.width > 50 && bounds.left < innerWidth && bounds.right > 0 && bounds.top < innerHeight && bounds.bottom > 0 }).every(image => image.complete && image.naturalWidth > 0), null, {timeout:15000}).catch(async err=>{const images=await page.evaluate(()=>[...document.images].filter(image=>!image.naturalWidth).map(image=>({src:image.src,position:[image.getBoundingClientRect().x,image.getBoundingClientRect().y].map(Math.round)})).filter(image=>image.position[0]<innerWidth && image.position[1]<innerHeight));throw Error(`${name}-${view} missing: ${JSON.stringify(images).slice(0,800)}; ${err.message}`)})
          await page.evaluate(() => document.fonts.ready)
          await page.waitForLoadState('networkidle', {timeout:20000}).catch(()=>{})
          const report = await page.evaluate(() => {
            const box = element => {const rect=element.getBoundingClientRect();return [rect.x,rect.y,rect.width,rect.height].map(Math.round)}
            return { title:document.title, viewport:[innerWidth,innerHeight], width:document.documentElement.scrollWidth, headings:[...document.querySelectorAll('h1,h2')].map(element=>({text:element.innerText,box:box(element)})), images:[...document.images].map(image=>({alt:image.alt, src:image.currentSrc || image.src, loaded:image.complete && image.naturalWidth>0, intrinsic:[image.naturalWidth,image.naturalHeight], box:box(image)})), firstLinks:[...document.querySelectorAll('main a[href]')].slice(0,5).map(link=>({text:link.innerText.trim(),href:link.getAttribute('href')})) }
          })
          const stem = `${prefix}-${candidate ? name + '-' : ''}${view}`
          await page.screenshot({path:path.join(__dirname, `${stem}.png`), fullPage:false, animations:'disabled', scale:'css'})
          if (candidate && name === 'home') {
            const shell = await page.evaluate(() => {
              const header = document.querySelector('header')
              const brand = header?.querySelector('[data-testid="nav-store-link"]')
              const visible = element => element && element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0
              const links = [...(header?.querySelectorAll('a[href]') || [])].filter(visible)
              const cart = links.find(element=>element.getAttribute('href') === '/us/cart')
              const range = document.createRange()
              if (cart) range.selectNodeContents(cart)
              const controls = {concierge:header.querySelector('[data-testid="ai-assistant-toggle"]'),menu:[...header.querySelectorAll('button')].find(button=>button.textContent.trim()==='Menu'),search:links.find(element=>element.getAttribute('href')==='/us/search'),cart}
              const utilityRects = Object.fromEntries(Object.entries(controls).map(([key,element])=>{const box=element?.getBoundingClientRect();return [key,box&&box.width&&box.height?{x:Math.round(box.x),y:Math.round(box.y),w:Math.round(box.width),h:Math.round(box.height)}:null]}))
              const boxes = Object.values(utilityRects).filter(Boolean)
              const intersects = boxes.flatMap((first,index)=>boxes.slice(index+1).map(second=>Math.max(0,Math.min(first.x+first.w,second.x+second.w)-Math.max(first.x,second.x))*Math.max(0,Math.min(first.y+first.h,second.y+second.h)-Math.max(first.y,second.y))))
              return {brand:brand?.innerText.trim(),visibleBrands:[...(header?.querySelectorAll('[data-testid="nav-store-link"]')||[])].filter(visible).length,
                search:links.some(element=>element.getAttribute('href') === '/us/search'),cart:cart?.innerText.trim(),cartTextLines:cart ? new Set([...range.getClientRects()].filter(rect=>rect.width>0 && rect.height>0).map(rect=>Math.round(rect.top))).size : null,
                utilityRects,utilityCount:boxes.length,largestUtilityOverlap:Math.max(0,...intersects),
                policyLinks:[...document.querySelectorAll('footer nav section:last-of-type a[href]')].map(link=>({label:link.innerText.trim(),href:link.getAttribute('href'),visible:visible(link)}))}
            })
            report.shell = shell
            if (view !== 'desktop') {
              const trigger = page.getByRole('button',{name:'Menu',exact:true})
              await trigger.click()
              await page.getByRole('button',{name:'Close menu'}).waitFor({state:'visible',timeout:4000})
              shell.menuOpened = true
              await page.keyboard.press('Escape')
              await page.getByRole('button',{name:'Close menu'}).waitFor({state:'hidden',timeout:4000})
              shell.escapeClosed = true
              const concierge = page.getByRole('button',{name:'Lighting concierge',exact:true})
              await concierge.click()
              await page.getByRole('dialog',{name:'Lighting concierge'}).waitFor({state:'visible',timeout:4000})
              shell.dialogOpened = true
              shell.focusInDialog = await page.getByRole('dialog',{name:'Lighting concierge'}).evaluate(panel=>panel.contains(document.activeElement))
              await page.screenshot({path:path.join(__dirname,`after-dialog-${view}.png`),animations:'disabled',scale:'css'})
              await page.keyboard.press('Escape')
              await page.getByRole('dialog',{name:'Lighting concierge'}).waitFor({state:'hidden',timeout:4000})
              await page.waitForFunction(()=>document.activeElement?.getAttribute('data-testid')==='ai-assistant-toggle',null,{timeout:4000})
              shell.dialogEscapeClosed = true
              shell.dialogFocusReturned = true
              if (shell.utilityCount!==4 || shell.largestUtilityOverlap!==0 || shell.utilityRects.concierge.w<44 || shell.utilityRects.concierge.h<44 || report.width!==viewport.width) throw Error(`Header overlap or target sizing: ${JSON.stringify(shell.utilityRects)}`)
            }
            await page.locator('footer').scrollIntoViewIfNeeded()
            await page.screenshot({path:path.join(__dirname,`after-footer-${view}.png`),animations:'disabled',scale:'css'})
          }
          if (candidate && name === 'catalog') {
            report.products = await page.locator('[data-testid="product-wrapper"]').evaluateAll(cards=>cards.map(card=>({text:card.innerText,href:card.closest('a')?.getAttribute('href')})))
          }
          if (candidate && name === 'product') {
            const gallery = page.getByTestId('gallery-main')
            report.gallery = {initial:await gallery.locator('img').first().getAttribute('src'),beforeText:(await gallery.innerText()).trim()}
            const advance = gallery.getByRole('button',{name:'Next image'})
            if (await advance.isVisible()) {
              await advance.click()
              await page.waitForFunction(src=>document.querySelector('[data-testid="gallery-main"] img')?.getAttribute('src') !== src,report.gallery.initial,{timeout:5000})
              report.gallery.next = await gallery.locator('img').first().getAttribute('src')
              await gallery.getByRole('button',{name:'Previous image'}).click()
              await page.waitForFunction(src=>document.querySelector('[data-testid="gallery-main"] img')?.getAttribute('src') === src,report.gallery.initial,{timeout:5000})
              report.gallery.previousRestored = true
            }
          }
          fs.writeFileSync(path.join(__dirname, `${stem}.json`), JSON.stringify({captured:new Date().toISOString(), origin, route, ...report, network:stats},null,2))
          console.log(stem, report.title, report.viewport, report.width, report.headings[0]?.text, report.images.length, JSON.stringify(stats.completed), JSON.stringify(stats.bad).slice(0,600))
          await page.close()
        }
      } finally { await context.close() }
    }
  } finally { await browser.close() }
}
run().catch(error=>{ console.error(error); process.exitCode=1 })
