import {test,expect} from '@playwright/test'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {parseEnv} from 'node:util'
const env=parseEnv(readFileSync(resolve(__dirname,'../../server/.env'),'utf8'))
const admin='http://localhost:9000'
const evidence=resolve(__dirname,'../../docs/verification/task-06')
test('admin analytics matches API for all shops and Shop A',async({page})=>{
 if(!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD)throw Error('Configure local admin credentials')
 await page.goto(admin+'/app')
 await page.locator('input[name="email"]').fill(env.ADMIN_EMAIL)
 await page.locator('input[name="password"]').fill(env.ADMIN_PASSWORD)
 await page.getByRole('button',{name:/continue|log in|sign in/i}).click()
 await page.waitForURL(url=>!url.pathname.includes('login'))
 await page.getByRole('link',{name:'Analytics',exact:true}).click()
 await expect(page.getByRole('heading',{name:'销售分析 / Analytics'})).toBeVisible()
 await expect(page.getByRole('button',{name:'Apply filters'})).toBeEnabled()
 await page.getByLabel('from',{exact:true}).fill('2026-11-01')
 await page.getByLabel('to',{exact:true}).fill('2026-11-30')
 for(const [label,file]of [['All shops','analytics-all-shops.png'],['TEST Shop A','analytics-shop-a.png']]){
  await page.getByLabel('Sales channel',{exact:true}).selectOption({label})
  const response=page.waitForResponse(r=>r.url().includes('/admin/myfy/analytics?') && r.request().method()==='GET')
  await page.getByRole('button',{name:'Apply filters',exact:true}).click()
  const r=await response;expect(r.status()).toBe(200);const data=await r.json()
  expect(data.filters.from).toBe('2026-11-01');expect(data.filters.to).toBe('2026-11-30')
  await expect(page.getByRole('button',{name:'Apply filters'})).toBeEnabled()
  expect(data.currencies.length).toBeGreaterThan(0)
  if(label==='All shops')expect(data.currencies.map((g:any)=>g.currency_code)).toEqual(['eur','usd'])
  for(const g of data.currencies){const section=page.getByTestId('currency-'+g.currency_code);for(const [k,v]of Object.entries(g.summary)){const text=['order_count','units_sold'].includes(k)?String(v):new Intl.NumberFormat('en',{style:'currency',currency:g.currency_code.toUpperCase()}).format(v as number);await expect(section.getByTestId(k)).toHaveText(text)}}
  await page.screenshot({path:`${evidence}/${file}`,fullPage:true})
 }
 await page.getByLabel('Sales channel',{exact:true}).selectOption({label:'All shops'})
 await page.getByLabel('Currency',{exact:true}).selectOption('eur')
 const filtered=page.waitForResponse(r=>r.url().includes('/admin/myfy/analytics?') && r.request().method()==='GET')
 await page.getByRole('button',{name:'Apply filters',exact:true}).click();expect((await filtered).status()).toBe(200)
 await expect(page.getByTestId('currency-eur')).toBeVisible();await expect(page.getByTestId('currency-usd')).toHaveCount(0)
})
