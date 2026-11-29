import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseShopifyCsv, parseCatalogV1Csv, plainHtml, LIMITS } from './parser'
import { CATALOG_V1_HEADERS as FH, CATALOG_V1_EXPLANATION as FE } from './catalog-schema'
import { planImport, productPayload, Snapshot, Settings } from './plan'
import { flags, report } from './cli'
const csv=(rows:string[][])=>Buffer.from(rows.map(r=>r.map(c=>'"'+c.replace(/"/g,'""')+'"').join(',')).join('\r\n'))
const single=(changes:Record<string,string>={})=>{const d={Handle:'test-one',Title:'TEST One','Variant Price':'1.20','Variant SKU':'TEST-ONE',...changes};return parseShopifyCsv(csv([Object.keys(d),Object.values(d)]))}
const fixture=(name:string)=>readFileSync(join(__dirname,'__fixtures__',`synthetic-${name}.csv`))
const empty:Snapshot={products:[],skus:[],currencies:['usd']}
const settings:Settings={currency:'usd',salesChannelId:'sc_test'}
test('Shopify grouping, metadata, prices and inventory kept inert',()=>{
 const r=parseShopifyCsv(fixture('shopify-valid'));assert.deepEqual(r.errors,[]);assert.equal(r.products.length,3);assert.equal(r.rowCount,7);assert.equal(r.products[0].variants.length,4)
 assert.equal(plainHtml(r.products[0].description),'TEST cotton & cloth');assert.equal(r.products[0].unmapped['TEST Custom'],'TEST raw')
 const plan=planImport(r,empty,{}),payload=productPayload(plan.create[0],r,{},'TEST time')
 assert.equal(payload.status,'draft');assert.equal(payload.variants[0].prices,undefined);assert.equal(payload.variants[0].metadata.myfy_import.raw_qty,'7');assert.equal(payload.variants[0].metadata.myfy_import.raw_prices[0].amount,'12.30');assert.equal('images' in payload,false);assert.ok(plan.needsReview[0].reasons.includes('currency_unconfirmed'));assert.equal(payload.variants[0].manage_inventory, undefined)
})
test('whole batch blocked for invalid synthetic fixtures',()=>{
 for(const [r,codes] of [[parseShopifyCsv(fixture('shopify-errors')),['duplicate_sku','text_limit','invalid_handle','invalid_integer']],[parseCatalogV1Csv(fixture('catalog-errors')),['invalid_integer','weight_conflict']]] as const){for(const code of codes)assert.ok(r.errors.some(e=>e.code===code),code);assert.equal(planImport(r,empty,settings).create.length,0)}
})
for(const [column,values] of Object.entries({'Variant Price':['-1','1.234','1e2','10000000000',''],'Variant Inventory Qty':['-1','1.2','2147483648'],'Variant Grams':['-1','1.2'],'Variant Weight Unit':['stone'],'Handle':['TEST BAD','-bad','a'.repeat(256)],'Variant SKU':['X'.repeat(65)],Title:['X'.repeat(256)]})) for(const value of values) test(`reject ${column} ${value.slice(0,20)}`,()=>assert.ok(single({[column]:value}).errors.length))
test('foreign SKU, published product and invalid currency block',()=>{
 const r=single();assert.ok(planImport(single({'Variant SKU':''}),empty,settings).needsReview[0].reasons.includes('missing_sku'))
 assert.ok(planImport(r,{...empty,skus:[{sku:'test-one',handle:'other'}]},settings).blocked.some(b=>b.code==='sku_other_handle'))
 assert.ok(planImport(r,empty,{currency:'eur'}).blocked.length)
 assert.ok(planImport(r,{...empty,products:[{id:'p',handle:'test-one',status:'published',variants:[],sales_channels:[]}]},settings).blocked.some(b=>b.code==='already_published'))
})
test('stable hash idempotency and preserve unrelated metadata/channels',()=>{
 const r=single(),first=planImport(r,empty,settings),payload=productPayload(first.create[0],r,settings,'first')
 const existing={id:'p',handle:'test-one',status:'draft',metadata:{...payload.metadata,external:'keep'},variants:[{id:'v',sku:'TEST-ONE',metadata:{external:'keep'}}],options:[{id:'opt',title:'Title',values:[{value:'Default Title'}]}],sales_channels:[{id:'sc_test'},{id:'sc_other'}]}
 const repeat=planImport(r,{...empty,products:[existing]},settings);assert.equal(repeat.unchanged.length,1);assert.equal(repeat.create.length,0)
 const updated=productPayload(repeat.unchanged[0],r,settings,'second');assert.equal(updated.variants[0].id,'v');assert.equal(updated.metadata['external'],'keep');assert.equal(updated.variants[0].metadata['external'],'keep');assert.equal(updated.sales_channels.length,2)
 assert.equal(planImport(single({'Variant Price':'2'}),{...empty,products:[existing]},settings).update.length,1)
})
test('Catalog v1 exact signatures, known quirk, source IDs and precision',()=>{
 const r=parseCatalogV1Csv(fixture('catalog-valid'));assert.deepEqual(r.errors,[]);assert.equal(r.rowCount,2);assert.equal(r.products[0].sourceStatus,'1');assert.equal(r.products[0].variants[0].weight,'1.00');assert.ok(r.warnings.some(w=>w.code==='catalog_v1_image_trailing_empty'))
 const cells:Record<string,string>=Object.fromEntries(FH.map(h=>[h,'']));Object.assign(cells,{id:'1',Handle:'test-fec',Title:'TEST Fec','Variant SKU':'TEST-FEC','Variant Price':'1','Variant Qty':'0','Variant Grams':'1','Variant Weight':'0.04','Variant Weight Unit':'oz'})
 const row=FH.map(h=>cells[h]);assert.deepEqual(parseCatalogV1Csv(csv([[...FH],[...FE],row])).errors,[])
 for(const rows of [[[...FH].reverse(),[...FE],row],[[...FH],['not explanation'],row],[[...FH],[...FE],[...row,'']]])assert.ok(parseCatalogV1Csv(csv(rows)).errors.length)
 const image=FH.map(h=>({id:'1','Image Src':'https://example.com/test.png','Image Position':'1'}[h]||''));assert.deepEqual(parseCatalogV1Csv(csv([[...FH],[...FE],row,image])).errors,[])
 image[0]='2';assert.ok(parseCatalogV1Csv(csv([[...FH],[...FE],row,image])).errors.length)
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
 try {const r=parseShopifyCsv(fixture('shopify-valid'));planImport(r,empty,settings);for(const name of ['parser.ts','plan.ts','model.ts','catalog-schema.ts']) assert.doesNotMatch(readFileSync(join(__dirname,name),'utf8'),/from ['"](?:node:)?(?:fs|http|https|dns|net|@medusajs)/)} finally {globalThis.fetch=original}
})
test('CLI explicit format, dry run, currency, channel and unknown flag validation',()=>{
 assert.equal(flags(['--file','fake.csv','--format','shopify']).commit,false)
 for(const args of [[],['--file','fake.csv','--format','auto'],['--file','fake.csv','--format','shopify','--commit'],['--file','fake.csv','--format','shopify','--stock-location','x']]) assert.throws(()=>flags(args))
})
test('capacity boundaries for products, variants, rows, columns and normalized text',()=>{
 const h=['Handle','Title','Variant Price','Variant SKU','Option1 Name','Option1 Value']
 assert.ok(parseShopifyCsv(csv([h,...Array.from({length:1001},(_,i)=>[`test-${i}`,'TEST','1',`TEST-${i}`,'',''])])).errors.some(e=>e.code==='product_limit'))
 assert.ok(parseShopifyCsv(csv([h,...Array.from({length:101},(_,i)=>['test-one','TEST','1',`TEST-${i}`,'Size',`${i}`])])).errors.some(e=>e.code==='variant_limit'))
 const imageHeaders=['Handle','Title','Variant Price','Variant SKU','Image Src']
 const imageRows=[['test-one','TEST','1','TEST-1',''],...Array.from({length:10000},()=>['test-one','','','','https://example.com/a'])]
 assert.ok(parseShopifyCsv(csv([imageHeaders,...imageRows])).errors.some(e=>e.code==='row_limit'))
 assert.ok(parseShopifyCsv(csv([Array.from({length:257},(_,i)=>`TEST${i}`)])).errors.some(e=>e.code==='column_limit'))
 assert.ok(single({'Body (HTML)':'x'.repeat(LIMITS.description+1)}).errors.some(e=>e.code==='text_limit'))
 assert.deepEqual(single({'Body (HTML)':`<p data-unused="${'x'.repeat(70000)}">TEST</p>`}).errors,[])
})
test('update guards preserve omitted variants, options and unowned prices',()=>{
 const r=single();const existing={id:'p',handle:'test-one',status:'draft',metadata:{myfy_import:{}},variants:[{id:'v',sku:'TEST-ONE',prices:[{currency_code:'eur'}]}],options:[{id:'o',title:'Title',values:[{value:'Default Title'}]}],sales_channels:[]}
 assert.ok(planImport(r,{...empty,products:[existing]},settings).blocked.some(b=>b.code==='unowned_prices'))
 assert.ok(planImport(r,{...empty,products:[{...existing,variants:[...existing.variants,{id:'v2',sku:'TEST-EXTRA',prices:[]}]}]},{}).blocked.some(b=>b.code==='existing_variant_omitted'))
 assert.ok(planImport(r,{...empty,products:[{...existing,options:[]}]},{}).blocked.some(b=>b.code==='option_schema_change'))
 assert.ok(planImport(r,{...empty,products:[{...existing,options:[{id:'o',title:'Title',values:[]}]}]},{}).blocked.some(b=>b.code==='option_values_change'))
})
test('non-contiguous grouping and original logical row numbers',()=>{
 const r=parseShopifyCsv(csv([['Handle','Title','Variant Price','Variant SKU','Option1 Name','Option1 Value'],['test-a','TEST\nA','1','TEST-A','Size','S'],['test-b','TEST B','2','TEST-B','',''],['test-a','','3','TEST-C','','M']]))
 assert.deepEqual(r.errors,[]);assert.deepEqual(r.products[0].sourceRows,[2,4]);assert.equal(r.products[0].variants[1].sourceRow,4)
})
test('Catalog v1 rejects every variant required-value gap and extra-cell near miss',()=>{
 const base:Record<string,string>={id:'1',Handle:'test-f',Title:'TEST F','Variant SKU':'TEST-F','Variant Price':'1','Variant Qty':'0','Variant Grams':'100','Variant Weight':'100','Variant Weight Unit':'g'}
 for(const key of ['Variant Price','Variant Qty','Variant Grams','Variant Weight','Variant Weight Unit']) {
  const d={...base,[key]:''};assert.ok(parseCatalogV1Csv(csv([[...FH],[...FE],FH.map(h=>d[h]??'')])).errors.length)
 }
 const img:Record<string,string>={id:'1',Handle:'test-f','Image Src':'https://example.com/a','Image Position':'1','Image Alt Text':'TEST'}
 assert.ok(parseCatalogV1Csv(csv([[...FH],[...FE],FH.map(h=>base[h]??''),[...FH.map(h=>img[h]??''),'']])).errors.some(e=>e.code==='cell_count'))
})

test('SEO columns become public metadata while raw cells remain preserved',()=>{
 const shopify=single({'SEO Title':'TEST SEO','SEO Description':'TEST description'})
 const catalog_v1=parseCatalogV1Csv(Buffer.from(fixture('catalog-valid').toString().replace('TEST Catalog,,,,,,,','TEST Catalog,,,,TEST SEO,,TEST description,')))
 for(const r of [shopify,catalog_v1]) {
  assert.deepEqual(r.errors,[])
  const plan=planImport(r,empty,settings), p=productPayload(plan.create[0],r,settings,'TEST')
  assert.equal(p.metadata.seo_title,'TEST SEO');assert.equal(p.metadata.seo_description,'TEST description')
  assert.ok(p.metadata.myfy_import.raw_rows.some(row=>Object.values(row.cells).includes('TEST SEO')))
 }
 const r=single(),p=productPayload(planImport(r,empty,settings).create[0],r,settings,'TEST')
 assert.equal('seo_title' in p.metadata,false);assert.equal('seo_description' in p.metadata,false)
})

test('empty CSV SEO preserves manual metadata, populated CSV replaces it',()=>{
 for (const value of ['', 'CSV SEO']) {
  const r=single({'SEO Title':value,'SEO Description':value})
  const entry=planImport(r,empty,settings).create[0]
  entry.existing={id:'p',handle:entry.handle,status:'draft',variants:[],sales_channels:[],metadata:{seo_title:'Manual',seo_description:'Manual description',custom:true}}
  const p=productPayload(entry,r,settings,'TEST')
  assert.equal(p.metadata.seo_title,value || 'Manual')
  assert.equal(p.metadata.seo_description,value || 'Manual description')
  assert.equal((p.metadata as Record<string,unknown>).custom,true)
 }
})

test('SKU-less create, unchanged re-plan and option matched update',()=>{
 const r=single({'Variant SKU':'','Option1 Name':'Size','Option1 Value':'TEST Small'})
 const first=planImport(r,empty,settings);assert.deepEqual(first.blocked,[])
 const payload=productPayload(first.create[0],r,settings,'TEST')
 assert.equal(payload.variants[0].sku,null)
 const existing={...payload,id:'p',variants:payload.variants.map(v=>({...v,id:'v',options:[{value:'test small',option:{title:'Size'}}]})),options:[{id:'o',title:'Size',values:[{value:'TEST Small'}]}]}
 const snapshot={...empty,products:[existing]}
 assert.equal(planImport(r,snapshot,settings).unchanged.length,1)
 const changed=single({'Variant SKU':'','Option1 Name':'Size','Option1 Value':'TEST Small','Variant Price':'2'})
 const plan=planImport(changed,snapshot,settings);assert.deepEqual(plan.blocked,[])
 assert.equal(productPayload(plan.update[0],changed,settings,'TEST').variants[0].id,'v')
 const duplicate=structuredClone(r);duplicate.products[0].variants.push(duplicate.products[0].variants[0])
 assert.ok(planImport(duplicate,empty,settings).blocked.some(b=>b.code==='duplicate_variant_options'))
 const parsed=parseShopifyCsv(csv([['Handle','Title','Variant Price','Variant SKU','Option1 Name','Option1 Value'],['test-a','TEST','1','','Size','S'],['test-a','','2','','','s']]))
 assert.ok(parsed.errors.some(e=>e.code==='duplicate_options'))
})

test('download CLI is explicit, dry-run safe and mutually exclusive',()=>{
 const base=['--file','TEST.csv','--format','shopify']
 const dry=flags([...base,'--download-images']);assert.equal(dry.downloadImages,true);assert.equal(dry.commit,false)
 assert.throws(()=>flags([...base,'--download-images','--attach-image-urls']),/one image mode/)
 assert.throws(()=>flags([...base,'--publish']))
})
test('rich HTML is preserved up to a bounded size',()=>{
 const html='<figure><img src="https://example.com/test.png"><figcaption>TEST</figcaption></figure>'+ '<!--'+ 'x'.repeat(125000)+'-->'
 const parsed=single({'Body (HTML)':html});assert.deepEqual(parsed.errors,[]);assert.equal(parsed.products[0].description,html)
 assert.ok(single({'Body (HTML)':'<!--'+'x'.repeat(256*1024)+'-->'}).errors.some(e=>e.code==='text_limit'))
})

test('image reports contain only counts and safe failure coordinates',async()=>{
 const parsed=single({'Image Src':'https://example.com/TEST-private-source.png'})
 const plan=planImport(parsed,empty,settings),f=flags(['--file','TEST.csv','--format','shopify','--download-images'])
 let output=''
 await report(f,parsed,plan,[],{writeFile:async text=>{output=text},close:async()=>{}} as any,undefined,{would_download:1,downloaded:0,reused:0,failed:[{handle:'test-one',position:1,code:'image_bad_type'}]})
 assert.doesNotMatch(output,/https:|TEST-private-source/)
 const data=JSON.parse(output);assert.equal(data.summary.images_would_download,1);assert.deepEqual(data.image_failures,[{handle:'test-one',position:1,code:'image_bad_type'}])
})

test('explicit Shopify tracking and policies map without inventing stock',()=>{
 for(const tracker of ['', 'shopify', 'TEST-provider']) for(const policy of ['continue','deny']) {
  const r=single({'Variant Inventory Tracker':tracker,'Variant Inventory Policy':policy,'Variant Inventory Qty':'0'})
  const plan=planImport(r,empty,settings), p=productPayload(plan.create[0],r,settings,'TEST')
  assert.equal(p.variants[0].manage_inventory,!!tracker)
  assert.equal(p.variants[0].allow_backorder,tracker ? policy==='continue' : undefined)
  assert.ok(plan.create[0].reviewFlags.includes('inventory_unverified'))
  assert.equal(p.variants[0].metadata.myfy_import.raw_qty,'0')
  const existing={...p,id:'p',variants:[{...p.variants[0],id:'v',options:[{value:'Default Title',option:{title:'Title'}}]}],options:[{id:'o',title:'Title',values:[{value:'Default Title'}]}]}
  const absent=single(), update=planImport(absent,{...empty,products:[existing]},settings)
  const v=productPayload(update.update[0],absent,settings,'TEST').variants[0]
  assert.equal(v.manage_inventory,undefined);assert.equal(v.allow_backorder,undefined)
  existing.metadata.myfy_import.content_hash='TEST-old-1.2.0'
  assert.equal(planImport(r,{...empty,products:[existing]},settings).update.length,1)
 }
 const r=single({'Variant Inventory Tracker':'shopify'})
 assert.equal(productPayload(planImport(r,empty,settings).create[0],r,settings,'TEST').variants[0].allow_backorder,undefined)
})
test('catalog_v1 explicit inventory tracker and policies',()=>{
 for(const tracker of ['1','2','']) for(const policy of ['1','2','3','']) {
  const r=parseCatalogV1Csv(fixture('catalog-valid'))
  for(const v of r.products[0].variants) Object.assign(v.raw,{'Inventory Police':tracker,'Inventory Police Type':policy})
  const v=productPayload(planImport(r,empty,settings).create[0],r,settings,'TEST').variants[0]
  assert.equal(v.manage_inventory,tracker ? tracker==='1' : undefined)
  assert.equal(v.allow_backorder,tracker==='1' && policy ? policy==='1' : undefined)
 }
})
