import { ExecArgs } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, Modules } from '@medusajs/framework/utils'
import { createProductsWorkflow, updateProductsWorkflow } from '@medusajs/medusa/core-flows'
import { flags, readInput, report, reserveReport } from '../import/cli'
import { ExistingProduct, planImport, productPayload, Settings } from '../import/plan'

export default async function importProducts({container,args}:ExecArgs) {
  const argv = args.length===1 && args[0].startsWith('myfy-argv-') ? JSON.parse(Buffer.from(args[0].slice(10),'base64url').toString('utf8')) : args
  const f=flags(argv), parsed=await readInput(f)
  const channels=container.resolve(Modules.SALES_CHANNEL)
  const contextErrors:string[]=[]
  let channelId=f.salesChannelId
  if(f.salesChannel || channelId) {
    const found=await channels.listSalesChannels(channelId?{id:channelId}:{name:f.salesChannel},{take:2})
    if(found.length!==1) contextErrors.push('sales_channel_not_found_or_ambiguous')
    else channelId=found[0].id
  }
  const query=container.resolve(ContainerRegistrationKeys.QUERY)
  const existing:ExistingProduct[]=[]
  // Full paginated identity snapshot catches case-insensitive collisions across all handles.
  for(let skip=0;;skip+=500) {
    const {data}=await query.graph({entity:'product',fields:['id','handle','status','metadata','variants.id','variants.sku','variants.metadata','variants.options.value','variants.options.option.title','variants.prices.currency_code','variants.prices.price_list_id','variants.prices.rules_count','options.id','options.title','options.values.value','sales_channels.id'],pagination:{skip,take:500}})
    existing.push(...data as ExistingProduct[]); if(data.length<500) break
  }
  const regionModule=container.resolve(Modules.REGION)
  const regions=await regionModule.listRegions({}, {take:null})
  const settings:Settings={currency:f.currency,salesChannelId:channelId,attachImageUrls:f.attachImageUrls}
  const plan=planImport(parsed,{products:existing,skus:existing.flatMap(p=>p.variants.filter(v=>v.sku).map(v=>({sku:v.sku!,handle:p.handle}))),currencies:regions.map(r=>r.currency_code)},settings)
  if(contextErrors.length) { plan.blocked.push(...contextErrors.map(code=>({handle:'*',code}))); plan.create=[];plan.update=[];plan.unchanged=[] }
  const output=await reserveReport(f) // Fail before writes if the report path exists or is unwritable.
  const written:string[]=[]
  if(!plan.blocked.length && f.commit) {
    try {
      for(const entry of [...plan.create,...plan.update]) {
        const payload=productPayload(entry,parsed,settings,new Date().toISOString())
        if(entry.existing) await updateProductsWorkflow(container).run({input:{products:[{...payload,id:entry.existing.id}]}})
        else await createProductsWorkflow(container).run({input:{products:[payload]}})
        written.push(entry.handle)
      }
    } catch {
      await report(f,parsed,plan,written,output,'workflow_failed; earlier products may have committed; inspect database before retry')
      throw Error('Import workflow failed; see report (source and internal error details suppressed)')
    }
  }
  await report(f,parsed,plan,written,output)
  if(plan.blocked.length) throw Error('Import blocked; no products written')
}
