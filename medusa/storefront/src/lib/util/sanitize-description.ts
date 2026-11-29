import sanitizeHtml from 'sanitize-html'

const allowedTags = 'p br h2 h3 h4 strong b em i u ul ol li blockquote table thead tbody tr th td figure figcaption img a span div hr small dl dt dd'.split(' ')
const suppressed = ['script','style','svg','iframe','input','button','form','video','source','audio','object','embed','math','template','noscript']
function validUrl(value:string|undefined, schemes:string[]) {
  if(!value || /[\u0000-\u0020\u007f]/.test(value))return false
  try {const url=new URL(value);return schemes.includes(url.protocol) && !url.username && !url.password} catch{return false}
}
export function localMediaOrigins(backendUrl?:string):string[] {
  if(!backendUrl)return []
  try {
    const url=new URL(backendUrl)
    if(url.protocol==='http:' && (url.hostname==='localhost' || url.hostname==='127.0.0.1'))return [url.origin]
  } catch {}
  return []
}
function validImageUrl(value:string|undefined, allowedHttpOrigins:string[]) {
  if(!value || /[\u0000-\u0020\u007f]/.test(value))return false
  try {
    const url=new URL(value)
    if(url.username || url.password)return false
    if(url.protocol==='https:')return true
    return url.protocol==='http:' && allowedHttpOrigins.includes(url.origin) && url.pathname.startsWith('/static/')
  } catch{return false}
}
export function sanitizeDescription(value:string, opts?:{allowedHttpOrigins?:string[]}):string {
  const allowedHttpOrigins=opts?.allowedHttpOrigins??[]
  return sanitizeHtml(value, {
    allowedTags,
    allowedAttributes:{img:['src','alt','width','height','loading','decoding'],a:['href','rel','target']},
    allowedSchemes:['https','http','mailto'],allowedSchemesByTag:{img:allowedHttpOrigins.length?['https','http']:['https']},allowProtocolRelative:false,
    nonTextTags:suppressed,
    transformTags:{
      img:(_tag,attrs)=>({tagName:'img',attribs:{
        ...(validImageUrl(attrs.src,allowedHttpOrigins)?{src:attrs.src}:{}),
        ...(attrs.alt?{alt:attrs.alt}:{}),
        ...(/^\d{1,5}$/.test(attrs.width??'')?{width:attrs.width}:{}),
        ...(/^\d{1,5}$/.test(attrs.height??'')?{height:attrs.height}:{}),loading:'lazy',decoding:'async',
      }}),
      a:(_tag,attrs):sanitizeHtml.Tag=>({tagName:'a',attribs:validUrl(attrs.href,['https:','http:','mailto:'])?{href:attrs.href,rel:'nofollow noopener noreferrer',target:'_blank'}:{}}),
    },
    exclusiveFilter:frame=>frame.tag==='img' && !frame.attribs.src,
  })
}
export const hasDescriptionHtml=(value:string)=>/<\/?[a-z][^>]*>/i.test(value)
/** Sanitizer decodes entities while parsing and re-escapes only HTML-sensitive characters. */
export function descriptionText(value:unknown,maxLength=5000):string {
  if(typeof value!=='string')return ''
  const text=sanitizeHtml(value,{allowedTags:[],allowedAttributes:{},nonTextTags:suppressed,textFilter:text=>text+' '})
  return text.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,maxLength)
}
