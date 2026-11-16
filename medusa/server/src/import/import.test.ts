import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseShopifyCsv, parseFecifyCsv, plainHtml, LIMITS } from './parser'
import { FECIFY_HEADERS as FH, FECIFY_EXPLANATION as FE } from './fecify-schema'
import { planImport, productPayload, Snapshot, Settings } from './plan'
import { flags } from './cli'
const csv=(rows:string[][])=>Buffer.from(rows.map(r=>r.map(c=>'"'+c.replace(/"/g,'""')+'"').join(',')).join('\r\n'))
const single=(changes:Record<string,string>={})=>{const d={Handle:'test-one',Title:'TEST One','Variant Price':'1.20','Variant SKU':'TEST-ONE',...changes};return parseShopifyCsv(csv([Object.keys(d),Object.values(d)]))}
const fixture=(name:string)=>readFileSync(join(__dirname,'__fixtures__',`synthetic-${name}.csv`))
const empty:Snapshot={products:[],skus:[],currencies:['usd']}
const settings:Settings={currency:'usd',salesChannelId:'sc_test'}
test('Shopify grouping, metadata, prices and inventory kept inert',()=>{
 const r=parseShopifyCsv(fixture('shopify-valid'));assert.deepEqual(r.errors,[]);assert.equal(r.products.length,3);assert.equal(r.rowCount,7);assert.equal(r.products[0].variants.length,4)
 assert.equal(r.products[0].description,'TEST cotton & cloth');assert.equal(r.products[0].unmapped['TEST Custom'],'TEST raw')
 const plan=planImport(r,empty,{}),payload=productPayload(plan.create[0],r,{},'TEST time')
 assert.equal(payload.status,'draft');assert.equal(payload.variants[0].prices,undefined);assert.equal(payload.variants[0].metadata.myfy_import.raw_qty,'7');assert.equal(payload.variants[0].metadata.myfy_import.raw_prices[0].amount,'12.30');assert.equal('images' in payload,false);assert.ok(plan.needsReview[0].reasons.includes('currency_unconfirmed'));assert.equal('manage_inventory' in payload.variants[0],false)
})
test('whole batch blocked for invalid synthetic fixtures',()=>{
 for(const [r,codes] of [[parseShopifyCsv(fixture('shopify-errors')),['duplicate_sku','text_limit','invalid_handle','invalid_integer']],[parseFecifyCsv(fixture('fecify-errors')),['invalid_integer','weight_conflict']]] as const){for(const code of codes)assert.ok(r.errors.some(e=>e.code===code),code);assert.equal(planImport(r,empty,settings).create.length,0)}
})
for(const [column,values] of Object.entries({'Variant Price':['-1','1.234','1e2','10000000000',''],'Variant Inventory Qty':['-1','1.2','2147483648'],'Variant Grams':['-1','1.2'],'Variant Weight Unit':['stone'],'Handle':['TEST BAD','-bad','a'.repeat(256)],'Variant SKU':['X'.repeat(65)],Title:['X'.repeat(256)]})) for(const value of values) test(`reject ${column} ${value.slice(0,20)}`,()=>assert.ok(single({[column]:value}).errors.length))
test('missing SKU, foreign SKU, published product and invalid currency block',()=>{
 const r=single();assert.ok(planImport(single({'Variant SKU':''}),empty,settings).blocked.some(b=>b.code==='missing_sku'))
 assert.ok(planImport(r,{...empty,skus:[{sku:'test-one',handle:'other'}]},settings).blocked.some(b=>b.code==='sku_other_handle'))
 assert.ok(planImport(r,empty,{currency:'eur'}).blocked.length)
 assert.ok(planImport(r,{...empty,products:[{id:'p',handle:'test-one',status:'published',variants:[],sales_channels:[]}]},settings).blocked.some(b=>b.code==='already_published'))
})
test('stable hash idempotency and preserve unrelated metadata/channels',()=>{
 const r=single(),first=planImport(r,empty,settings),payload=productPayload(first.create[0],r,settings,'first')
 const existing={id:'p',handle:'test-one',status:'draft',metadata:{...payload.metadata,external:'keep'},variants:[{id:'v',sku:'TEST-ONE',metadata:{external:'keep'}}],options:[],sales_channels:[{id:'sc_test'},{id:'sc_other'}]}
 const repeat=planImport(r,{...empty,products:[existing]},settings);assert.equal(repeat.unchanged.length,1);assert.equal(repeat.create.length,0)
 const updated=productPayload(repeat.unchanged[0],r,settings,'second');assert.equal(updated.variants[0].id,'v');assert.equal(updated.metadata['external'],'keep');assert.equal(updated.variants[0].metadata['external'],'keep');assert.equal(updated.sales_channels.length,2)
 assert.equal(planImport(single({'Variant Price':'2'}),{...empty,products:[existing]},settings).update.length,1)
})
test('Fecify exact signatures, known quirk, source IDs and precision',()=>{
 const r=parseFecifyCsv(fixture('fecify-valid'));assert.deepEqual(r.errors,[]);assert.equal(r.rowCount,2);assert.equal(r.products[0].sourceStatus,'1');assert.equal(r.products[0].variants[0].weight,'1.00');assert.ok(r.warnings.some(w=>w.code==='fecify_image_trailing_empty'))
 const cells:Record<string,string>=Object.fromEntries(FH.map(h=>[h,'']));Object.assign(cells,{id:'1',Handle:'test-fec',Title:'TEST Fec','Variant SKU':'TEST-FEC','Variant Price':'1','Variant Qty':'0','Variant Grams':'1','Variant Weight':'0.04','Variant Weight Unit':'oz'})
 const row=FH.map(h=>cells[h]);assert.deepEqual(parseFecifyCsv(csv([[...FH],[...FE],row])).errors,[])
 for(const rows of [[[...FH].reverse(),[...FE],row],[[...FH],['not explanation'],row],[[...FH],[...FE],[...row,'']]])assert.ok(parseFecifyCsv(csv(rows)).errors.length)
 const image=FH.map(h=>({id:'1','Image Src':'https://example.com/test.png','Image Position':'1'}[h]||''));assert.deepEqual(parseFecifyCsv(csv([[...FH],[...FE],row,image])).errors,[])
 image[0]='2';assert.ok(parseFecifyCsv(csv([[...FH],[...FE],row,image])).errors.length)
})
test('UTF8 BOM, strict quotes, headers, counts and limits',()=>{
 assert.deepEqual(parseShopifyCsv(Buffer.concat([Buffer.from([239,187,191]),csv([['Handle','Title','Variant Price','Variant SKU'],['test-one','TEST\nOne','1','TEST-ONE']])])).errors,[])
 for(const b of [Buffer.from([255]),Buffer.from('Handle,Title,Variant Price\ntest-one,a"b,1'),csv([['Handle','Title','Variant Price','title']]),csv([['Handle','Title','Variant Price'],['a','b']]),csv([['Handle','Title','Variant Price','URL handle']])])assert.ok(parseShopifyCsv(b).errors.length)
 assert.equal(parseShopifyCsv(Buffer.alloc(LIMITS.bytes+1)).errors[0].code,'byte_limit')
})
test('options, grouping, image conflicts and strict HTTP URL syntax',()=>{
 for(const changes of [{'Option2 Name':'Size','Option2 Value':'S'},{'Option1 Value':'S'},{'Image Src':'file:///tmp/x'},{'Image Src':'https://user:pass@example.com/x'},{'Image Alt Text':'TEST orphan'}])assert.ok(single(changes as unknown as Record<string,string>).errors.length)
 const rows=[['Handle','Title','Variant Price','Variant SKU','Option1 Name','Option1 Value'],['test-one','TEST One','1','TEST-ONE','Size','S'],['test-one','','2','TEST-TWO','','s']];assert.ok(parseShopifyCsv(csv(rows)).errors.some(e=>e.code==='duplicate_options'))
 rows[2]=['test-one','TEST conflict','2','TEST-TWO','','M'];assert.ok(parseShopifyCsv(csv(rows)).errors.some(e=>e.code==='conflicting_product_value'))
})
test('plain paragraphs suppress active content',()=>{assert.equal(plainHtml('<p>A &amp; B</p><svg><text>hidden</text></svg><div>C<br>D</div>'),'A & B\n\nC\n\nD');assert.equal(plainHtml('<script>hidden'),'')})
test('pure parser/plan never fetch, import network, fs or framework',()=>{
 const original=globalThis.fetch;globalThis.fetch=(()=>{throw Error('network forbidden')}) as typeof fetch
 try {const r=parseShopifyCsv(fixture('shopify-valid'));planImport(r,empty,settings);for(const name of ['parser.ts','plan.ts','model.ts','fecify-schema.ts']) assert.doesNotMatch(readFileSync(join(__dirname,name),'utf8'),/from ['"](?:node:)?(?:fs|http|https|dns|net|@medusajs)/)} finally {globalThis.fetch=original}
})
test('CLI explicit format, dry run, currency, channel and unknown flag validation',()=>{
 assert.equal(flags(['--file','fake.csv','--format','shopify']).commit,false)
 for(const args of [[],['--file','fake.csv','--format','auto'],['--file','fake.csv','--format','shopify','--commit'],['--file','fake.csv','--format','shopify','--stock-location','x']]) assert.throws(()=>flags(args))
})
