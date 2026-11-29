import {defineRouteConfig} from '@medusajs/admin-sdk'
import {Container,Heading,Text,Button,Input,Table} from '@medusajs/ui'
import {useEffect,useState,useRef} from 'react'
import type {aggregate} from '../../../analytics'
type Result=ReturnType<typeof aggregate>
const money=(v:number,c:string)=>new Intl.NumberFormat('en',{style:'currency',currency:c.toUpperCase()}).format(v)
export default function Analytics(){
 const [query,setQuery]=useState({from:'',to:'',tz:'',sales_channel_id:'',currency_code:''})
 const [channels,setChannels]=useState<{id:string;name:string}[]>([])
 const [currencies,setCurrencies]=useState<string[]>([])
 const [data,setData]=useState<Result|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true)
 const [aiQuestion,setAiQuestion]=useState('对比各店铺近 30 天的订单、客单价、Top 3 畅销变体，并指出未捕获付款风险')
 const [aiLoading,setAiLoading]=useState(false)
 const [aiResult,setAiResult]=useState<{answer:string;markdown_report:string;trace_id:string;model:string;anomalies:{severity:string;title:string;detail:string}[]}|null>(null)
 const [digestStatus,setDigestStatus]=useState('')
 const requestId=useRef(0)
 const params=()=>new URLSearchParams(Object.entries(query).filter(([,v])=>v))
 async function askCopilot(q=aiQuestion){
  if(!q.trim())return
  setAiLoading(true);setDigestStatus('')
  try{
   const r=await fetch('/admin/myfy/ai/analytics-copilot',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q,...query})})
   const d=await r.json();if(!r.ok)throw Error(d.message || 'Copilot failed')
   setAiResult(d)
  }catch(e){setAiResult({answer:(e as Error).message,markdown_report:'',trace_id:'',model:'error',anomalies:[]})}
  finally{setAiLoading(false)}
 }
 async function sendDigest(){
  setDigestStatus('正在巡检并生成异常日报…')
  try{
   const r=await fetch('/admin/myfy/ai/anomaly-digest',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({from:query.from,to:query.to,tz:query.tz})})
   const d=await r.json();if(!r.ok)throw Error(d.message || 'Digest failed')
   setDigestStatus(`巡检完成：发现 ${d.anomalies.length} 条提示；Mailpit 邮件${d.email_dispatched?'已发送':'未配置'}（trace: ${d.trace_id}）`)
  }catch(e){setDigestStatus((e as Error).message)}
 }
 function downloadMarkdown(md:string){
  const blob=new Blob([md],{type:'text/markdown;charset=utf-8'})
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`myfy-analytics-report-${query.to || 'latest'}.md`;a.click()
 }
 async function load(){const id=++requestId.current;setLoading(true);setError('');try{const r=await fetch('/admin/myfy/analytics?'+params(),{credentials:'include'});const d=await r.json();if(id!==requestId.current)return;if(!r.ok)throw Error(d.message || 'Request failed');setData(d);setQuery(q=>({...q,from:q.from || d.filters.from,to:q.to || d.filters.to,tz:q.tz || d.filters.tz}));setCurrencies(old=>Array.from(new Set([...old,...d.currencies.map((g:any)=>g.currency_code)])))}catch(e){if(id===requestId.current){setError((e as Error).message);setData(null)}}finally{if(id===requestId.current)setLoading(false)}}
 useEffect(()=>{void load();void (async()=>{const all:{id:string;name:string}[]=[];for(let offset=0;;offset+=100){const r=await fetch(`/admin/sales-channels?limit=100&offset=${offset}`,{credentials:'include'});if(!r.ok)throw Error('Unable to load channels');const d=await r.json();all.push(...d.sales_channels);if(all.length>=d.count)break}setChannels(all)})().catch(e=>setError(e.message))},[])
 const field=(k:keyof typeof query,v:string)=>setQuery(q=>({...q,[k]:v}))
 return <Container className="flex flex-col gap-6" data-testid="analytics-page">
 <Heading level="h1">销售分析 / Analytics</Heading>
 <form className="flex flex-wrap items-end gap-4" onSubmit={e=>{e.preventDefault();void load()}}>
 {(['from','to','tz'] as const).map(k=><label key={k}>{k}<Input aria-label={k} type={k==='tz'?'text':'date'} value={query[k]} onChange={e=>field(k,e.target.value)}/></label>)}
 <label>Sales channel<select aria-label="Sales channel" className="block border rounded p-2" value={query.sales_channel_id} onChange={e=>field('sales_channel_id',e.target.value)}><option value="">All shops</option>{channels.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
 <label>Currency<select aria-label="Currency" className="block border rounded p-2" value={query.currency_code} onChange={e=>field('currency_code',e.target.value)}><option value="">All currencies (separate)</option>{currencies.map(c=><option key={c} value={c}>{c.toUpperCase()}</option>)}</select></label>
 <Button type="submit" disabled={loading}>{loading?'Loading…':'Apply filters'}</Button>
 </form>
 {error && <Text role="alert">{error}</Text>}
 {data && <>
 <Text>{data.definition}</Text><Text>Window: {data.filters.from} – {data.filters.to} · {data.filters.tz} · max 366 days · top 10</Text>
 <div className="flex gap-4">{['summary','top'].map(section=><a key={section} href={'/admin/myfy/analytics?'+new URLSearchParams({...Object.fromEntries(Object.entries(data.filters).filter(([k])=>['from','to','tz','sales_channel_id','currency_code'].includes(k))) as Record<string,string>,format:'csv',section})}>Export {section} CSV</a>)}</div>
 {!data.currencies.length && <Text>No orders in this window.</Text>}
 {data.currencies.map(g=><section key={g.currency_code} data-testid={'currency-'+g.currency_code} className="flex flex-col gap-4 border-t pt-4">
 <Heading level="h2">{g.currency_code.toUpperCase()}</Heading>
 <div className="grid grid-cols-3 gap-4">{Object.entries(g.summary).map(([k,v])=><div key={k}><Text>{k.replaceAll('_',' ')}</Text><Heading level="h3" data-testid={k}>{['order_count','units_sold'].includes(k)?v:money(v,g.currency_code)}</Heading></div>)}</div>
 <Text>Captured: {g.captured.order_count} orders · {money(g.captured.net_total,g.currency_code)}; authorized/uncaptured: {g.authorized_uncaptured.order_count} orders · {money(g.authorized_uncaptured.net_total,g.currency_code)}</Text>
 <Text>Payment status: {Object.entries(g.payment_status).map(([s,m])=>`${s}: ${m.order_count}`).join(' · ')}</Text>
 <Heading level="h3">Daily net total</Heading>
 <div className="flex h-32 items-end gap-1" role="img" aria-label="Daily net total trend">{g.daily.map(d=><div key={d.date} title={`${d.date}: ${money(d.net_total,g.currency_code)}; ${d.order_count} orders; ${d.units} units`} style={{height:Math.max(1,d.net_total/Math.max(1,...g.daily.map(x=>x.net_total))*100)+'%',flex:1,background:'#6366f1'}}/>)}</div>
 <details><summary>Daily figures</summary><Table><Table.Header><Table.Row>{['Date','Orders','Net total','Units'].map(x=><Table.HeaderCell key={x}>{x}</Table.HeaderCell>)}</Table.Row></Table.Header><Table.Body>{g.daily.map(d=><Table.Row key={d.date}><Table.Cell>{d.date}</Table.Cell><Table.Cell>{d.order_count}</Table.Cell><Table.Cell>{money(d.net_total,g.currency_code)}</Table.Cell><Table.Cell>{d.units}</Table.Cell></Table.Row>)}</Table.Body></Table></details>
 {([['Products',g.top_products],['Variants',g.top_variants]] as const).map(([label,tops])=><div key={label}>{(['by_units','by_revenue'] as const).map(sort=><div key={sort}><Heading level="h3">Top {label} {sort.replaceAll('_',' ')}</Heading><Table><Table.Header><Table.Row>{['Product','Variant / SKU','Units','Item revenue'].map(x=><Table.HeaderCell key={x}>{x}</Table.HeaderCell>)}</Table.Row></Table.Header><Table.Body>{tops[sort].map(r=><Table.Row key={r.id}><Table.Cell>{r.product_title}</Table.Cell><Table.Cell>{r.variant_title} {r.sku}</Table.Cell><Table.Cell>{r.units}</Table.Cell><Table.Cell>{money(r.revenue,g.currency_code)}</Table.Cell></Table.Row>)}</Table.Body></Table></div>)}</div>)}
 </section>)}
 </>}
 <section className="flex flex-col gap-4 border-t pt-6" data-testid="analytics-copilot">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <Heading level="h2">AI 销量库经营助手 (Text-to-Analytics Copilot)</Heading>
   <Button type="button" variant="secondary" onClick={()=>void sendDigest()}>触发异常巡检并推送 Mailpit</Button>
  </div>
  <Text>通过受控语义工具调用 20 位 BigInt 精确聚合引擎（禁止任意 SQL），支持多店对比、异常诊断与 Markdown 经营周报导出。</Text>
  <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void askCopilot()}}>
   <Input className="min-w-[320px] flex-1" value={aiQuestion} onChange={e=>setAiQuestion(e.target.value)} placeholder="例如：对比 Shop A 和 Shop B 的客单价与未捕获付款风险" />
   <Button type="submit" disabled={aiLoading}>{aiLoading?'分析中…':'AI 分析'}</Button>
  </form>
  {digestStatus && <Text>{digestStatus}</Text>}
  {aiResult && <div className="flex flex-col gap-3 rounded-lg border p-4 bg-ui-bg-subtle">
   <div className="flex items-center justify-between">
    <Text className="text-xs">model: {aiResult.model} · trace: {aiResult.trace_id}</Text>
    {aiResult.markdown_report && <Button type="button" size="small" variant="secondary" onClick={()=>downloadMarkdown(aiResult.markdown_report)}>导出 Markdown 周报</Button>}
   </div>
   <pre className="whitespace-pre-wrap text-sm font-sans">{aiResult.answer}</pre>
  </div>}
 </section>
 </Container>
}
export const config=defineRouteConfig({label:'Analytics'})
