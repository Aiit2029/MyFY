import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sanitizeDescription,descriptionText,hasDescriptionHtml,localMediaOrigins} from '../src/lib/util/sanitize-description.ts'
import {imageAlt} from '../src/lib/util/image-alt.ts'
import {productCopy,buildProductStructuredData} from '../src/lib/seo/product.ts'
test('description allowlist suppresses active content and unsafe URLs',()=>{
 const html=sanitizeDescription('<p id="x" class="x" style="color:red" onclick="bad()">TEST text<script>secret()</script><style>hidden</style><svg><text>hidden</text></svg><iframe>hidden</iframe><form><input><button>hidden</button></form><video><source>hidden</video><a href="javascript:bad()">TEST link</a><img src="data:image/png;base64,xxx" onerror="bad()"><img src="http://example.com/a.png"></p>')
 assert.doesNotMatch(html,/secret|hidden|javascript:|data:|onerror|onclick|style=|class=|id=|<img/)
 assert.match(html,/TEST text/);assert.match(html,/TEST link/)
})
test('figures, tables and https images retained with fixed safe attributes',()=>{
 const html=sanitizeDescription('<figure><img src="https://example.com/test.png" alt="TEST image" width="800" height="400" style="width:9999px"><figcaption>TEST caption</figcaption></figure><table><tbody><tr><td>TEST cell</td></tr></tbody></table><a href="https://example.com/test">TEST external</a>')
 for(const value of ['<figure>','TEST caption','<table>','loading="lazy"','decoding="async"','alt="TEST image"','rel="nofollow noopener noreferrer"','target="_blank"'])assert.ok(html.includes(value),value)
 assert.doesNotMatch(html,/style=/)
 assert.equal(hasDescriptionHtml('TEST\nplain'),false)
 assert.equal(descriptionText('<p>TEST &amp; text</p><p>next</p><script>bad</script>'),'TEST & text next')
})
test('text descriptions cap metadata and JSON-LD and suppress malformed active HTML',()=>{
 assert.equal(descriptionText('<script>TEST hidden'),'')
 assert.equal(productCopy({title:'TEST',metadata:{seo_description:'<b>'+ 'x'.repeat(300)+'</b>'}}).description.length,160)
 const data=buildProductStructuredData({product:{title:'TEST',description:'<p>'+'x'.repeat(6000)+'</p>'},productUrl:'https://example.com/test'})
 assert.equal(data.description.length,5000);assert.doesNotMatch(data.description,/<p>/)
})
test('image alt prefers image metadata then importer map then product title',()=>{
 const p={title:'TEST title',images:[{url:'https://example.com/test.png',metadata:{alt:'TEST metadata'}}],metadata:{myfy_import:{image_alt:{'https://example.com/test.png':'TEST map'}}}}
 assert.equal(imageAlt(p,p.images[0].url),'TEST metadata');delete p.images[0].metadata
 assert.equal(imageAlt(p,p.images[0].url),'TEST map');assert.equal(imageAlt(p,'https://example.com/other'),'TEST title')
})
test('local media origin allowlist permits only configured localhost /static/ images and blocks bypasses',()=>{
 assert.deepEqual(localMediaOrigins('http://localhost:9000'),['http://localhost:9000'])
 assert.deepEqual(localMediaOrigins('http://127.0.0.1:9000/api'),['http://127.0.0.1:9000'])
 assert.deepEqual(localMediaOrigins('http://example.com:9000'),[])
 assert.deepEqual(localMediaOrigins('https://api.example.com'),[])
 const html='<img src="http://localhost:9000/static/myfy-1.jpg" alt="local"><img src="http://localhost:9000/admin/x.jpg"><img src="http://example.com/static/x.jpg">'
 assert.doesNotMatch(sanitizeDescription(html),/<img/)
 const allowed=sanitizeDescription(html,{allowedHttpOrigins:localMediaOrigins('http://localhost:9000')})
 assert.ok(allowed.includes('src="http://localhost:9000/static/myfy-1.jpg"'))
 assert.doesNotMatch(allowed,/admin\/x\.jpg|example\.com/)
 const mxss=sanitizeDescription('<p><noscript><img src="https://example.com/x.png" onerror="bad()"></noscript></textarea/><script>bad()</script>safe</p>')
 assert.doesNotMatch(mxss,/onerror|script|bad\(\)/)
 assert.ok(mxss.includes('safe'))
})
