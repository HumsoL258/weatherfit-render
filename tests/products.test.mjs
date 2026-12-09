import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../worker/index.js';
import {normalizeProductURL,parseProductHTML} from '../worker/products.js';
import {makeDB,makeBucket,request,png} from './helpers.mjs';
const source='https://www.uniqlo.com/us/en/products/E483880-000/00';
const image='https://image.uniqlo.com/test-shirt.png';
const html=()=>`<html><head><script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org','@type':'Product',name:'棉质衬衫 & 蓝色',color:'蓝色',image:[image],offers:{price:'129.90',priceCurrency:'CNY'},brand:{name:'测试品牌'}})}</script></head></html>`;
const structured=value=>`<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const page=value=>new Response(value,{headers:{'Content-Type':'text/html; charset=utf-8'}});
const picture=()=>new Response(png,{headers:{'Content-Type':'image/png'}});
async function setup(fetcher=async url=>url.startsWith('https://image.')?picture():page(html())){const env={DB:makeDB(),BUCKET:makeBucket()},app=createApp({},fetcher);for(const user of ['alice','bob'])await app.fetch(request('/api/profile',{user,method:'POST',json:{city:'hangzhou',style:'简约自然',sensitivity:0}}),env);return {env,app}}
const call=(c,path,options={})=>c.app.fetch(request(path,options),c.env);
const inspect=c=>call(c,'/api/imports',{method:'POST',json:{url:source}});
const fields={name:'我的衬衫',category:'上装',color:'蓝色',warmth:2,style:'百搭',owned:false,imageIndex:0};
async function draft(c){const response=await inspect(c);assert.equal(response.status,201);return (await response.json()).import}

test('JD storefront HTML is rejected as a capture fallback and tracking tags are stripped',async()=>{
  const c=await setup(async url=>{
    assert.equal(url,'https://item.jd.com/100403085892.html');
    return page('<title>京东(JD.COM)-正品低价、品质保障、配送及时、轻松购物！</title>');
  });
  const response=await call(c,'/api/imports',{method:'POST',json:{url:'https://item.jd.com/100403085892.html?spmTag=tracking'}});
  assert.equal(response.status,422);
  assert.equal((await response.json()).code,'PRODUCT_CAPTURE_REQUIRED');
  assert.equal(c.env.BUCKET.files.size,0);
});

test('public HTTPS allowlist rejects private hosts, credential URLs and lookalike domains',()=>{for(const url of ['http://item.jd.com/1.html','https://127.0.0.1/','https://2130706433/','https://[::1]/','https://localhost/','https://item.jd.com.evil.test/a','https://evil.test/x','https://admin.uniqlo.com/private','https://name:pass@item.jd.com/1.html','https://item.jd.com:8443/a','file:///etc/passwd'])assert.throws(()=>normalizeProductURL(url));assert.equal(normalizeProductURL('这件不错 https://item.jd.com/123.html?utm_source=x&sku=4').href,'https://item.jd.com/123.html?sku=4');assert.throws(()=>normalizeProductURL('https://localhost.test/a'));assert.equal(normalizeProductURL('https://example.com/item',{manual:true}).hostname,'example.com')});
test('parser reads JSON-LD graph, Product types, real zero price and image objects',()=>{const product=parseProductHTML(`<script type='application/ld+json'>${JSON.stringify({'@graph':[{'@type':'https://schema.org/Product',name:'衬衫',image:{contentUrl:image},offers:[{price:0,priceCurrency:'USD'}],color:'白色'}]})}</script>`,source);assert.equal(product.title,'衬衫');assert.equal(product.price,'0');assert.equal(product.currency,'USD');assert.equal(product.images[0],image);assert.equal(product.method,'JSON-LD Product')});
test('Open Graph fallback decodes entities, resolves allowed images, never invents price',()=>{const product=parseProductHTML('<meta content="Cotton &amp; Linen" property="og:title"><meta property="og:image" content="//image.uniqlo.com/test.jpg"><meta name="description" content="轻薄 &quot;衬衫&quot;"><script type="application/ld+json">invalid</script>',source);assert.equal(product.title,'Cotton & Linen');assert.equal(product.images[0],'https://image.uniqlo.com/test.jpg');assert.equal(product.price,null);assert.equal(product.description,'轻薄 "衬衫"');assert.equal(product.method,'网页分享信息')});
test('parser ignores private images and rejects login/challenge pages',()=>{const product=parseProductHTML('<meta property="og:title" content="衬衫"><meta property="og:image" content="https://127.0.0.1/private">',source);assert.deepEqual(product.images,[]);for(const title of ['安全验证','Access Denied','Just a moment','请登录淘宝'])assert.throws(()=>parseProductHTML(`<title>${title}</title>`,source))});
test('import fetch sends no user authorization or cookies, stores image privately',async()=>{const requests=[];const c=await setup(async(url,options)=>{requests.push({url,options});return url===image?picture():page(html())});const d=await draft(c);assert.equal(d.images.length,1);assert.equal(d.product.price,'129.90');assert.equal((await call(c,d.images[0].url)).status,200);assert.equal((await call(c,d.images[0].url,{user:'bob'})).status,404);assert.equal(JSON.stringify(d).includes('product-imports/'),false);for(const {options} of requests){assert.equal(options.redirect,'manual');assert.equal(options.headers.Cookie,undefined);assert.equal(options.headers.Authorization,undefined);assert.match(options.headers['User-Agent'],/WeatherFit/)}});
test('anonymous, cross-account read, commit and deletion are rejected',async()=>{const c=await setup(),d=await draft(c);assert.equal((await call(c,'/api/imports',{user:null})).status,401);for(const [suffix,method] of [['','GET'],['/commit','POST'],['','DELETE']])assert.equal((await call(c,`/api/imports/${d.id}${suffix}`,{user:'bob',method,...(method==='POST'?{json:fields}:{})})).status,404);assert.deepEqual((await (await call(c,'/api/imports',{user:'bob'})).json()).imports,[]);assert.equal((await call(c,'/api/imports',{method:'POST',origin:'https://evil.test',json:{url:source}})).status,403)});
test('redirect targets are revalidated before following, including image redirects',async()=>{let visited=[];const c=await setup(async url=>{visited.push(url);return new Response(null,{status:302,headers:{Location:'https://127.0.0.1/private'}})});assert.equal((await inspect(c)).status,400);assert.deepEqual(visited,[source]);visited=[];const images=await setup(async url=>{visited.push(url);return url===source?page(html()):new Response(null,{status:302,headers:{Location:'https://private.local/x'}})});const d=await draft(images);assert.equal(d.images.length,0);assert.equal(visited.length,2);assert.equal(visited.includes('https://private.local/x'),false)});
test('blocked pages fail truthfully and oversized or invalid image data never becomes a product photo',async()=>{const blocked=await setup(async()=>new Response('verification',{status:403}));assert.equal((await inspect(blocked)).status,502);assert.equal((await blocked.env.DB.prepare('SELECT COUNT(*) AS count FROM product_imports').first()).count,0);for(const response of [()=>new Response('html',{headers:{'Content-Type':'image/png'}}),()=>new Response(new Uint8Array(2*1024*1024+1),{headers:{'Content-Type':'image/png'}})]){const c=await setup(async url=>url===source?page(html()):response());const d=await draft(c);assert.equal(d.images.length,0);assert.equal(c.env.BUCKET.files.size,0);assert.ok(d.product.warnings.length)}});
test('saving defaults to wishlist and cannot pollute real wardrobe recommendations',async()=>{const c=await setup(),d=await draft(c);const response=await call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:fields});assert.equal(response.status,201);const g=(await response.json()).garment;assert.equal(g.status,'待购');assert.equal(g.source.url,source);assert.equal(g.source.price,'129.90');assert.equal((await call(c,g.image)).status,200);assert.equal((await call(c,d.images[0].url)).status,404);assert.equal((await c.env.DB.prepare("SELECT COUNT(*) AS count FROM garments WHERE user_id=? AND status='可穿'").bind('alice').first()).count,0);const second=(await (await call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:fields})).json());assert.equal(second.alreadySaved,true);assert.equal(second.garment.id,g.id);assert.equal((await c.env.DB.prepare('SELECT COUNT(*) AS count FROM garments').first()).count,1)});
test('owned checkbox enables usable status, and source survives an independent client',async()=>{const c=await setup(),d=await draft(c);const g=(await (await call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:{...fields,owned:true}})).json()).garment;assert.equal(g.status,'可穿');const second=createApp();const garments=(await (await second.fetch(request('/api/garments'),c.env)).json()).garments;assert.equal(garments[0].source.url,source);assert.equal((await second.fetch(request(g.image,{user:'bob'}),c.env)).status,404);assert.equal((await call(c,`/api/garments/${g.id}`,{method:'PATCH',json:{status:'待购'}})).status,200)});
test('deleting a saved import preserves garment; deleting garment nulls the import relationship',async()=>{const c=await setup(),d=await draft(c);const g=(await (await call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:fields})).json()).garment;await call(c,`/api/garments/${g.id}`,{method:'DELETE'});const row=(await (await call(c,`/api/imports/${d.id}`)).json()).import;assert.equal(row.garmentId,null);assert.equal((await call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:fields})).status,409);await call(c,`/api/imports/${d.id}`,{method:'DELETE'});assert.equal(c.env.BUCKET.files.size,0);const other=await draft(c);const saved=(await (await call(c,`/api/imports/${other.id}/commit`,{method:'POST',json:fields})).json()).garment;await call(c,`/api/imports/${other.id}`,{method:'DELETE'});assert.equal((await call(c,saved.image)).status,200)});
test('manual fallback stores provided image and source without fetching external sites',async()=>{let calls=0;const c=await setup(async()=>{calls++;throw Error('must not fetch')});const form=new FormData();form.set('url','https://example.com/my-shirt');form.set('title','手动商品');form.set('image',new Blob([png],{type:'image/png'}),'shirt.png');const response=await call(c,'/api/imports',{method:'POST',body:form});assert.equal(response.status,201);const d=(await response.json()).import;assert.equal(d.product.method,'手动补充');assert.equal(d.product.price,null);assert.equal(d.images.length,1);assert.equal(calls,0)});
test('expired drafts are cleaned and cannot be committed',async()=>{const c=await setup(),d=await draft(c);await c.env.DB.prepare('UPDATE product_imports SET expires_at=0 WHERE id=?').bind(d.id).run();assert.equal((await call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:fields})).status,410);assert.deepEqual((await (await call(c,'/api/imports')).json()).imports,[]);assert.equal(c.env.BUCKET.files.size,0)});
test('parallel commit creates one garment; invalid fields create none',async()=>{const c=await setup(),d=await draft(c);assert.equal((await call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:{...fields,imageIndex:7}})).status,400);const results=await Promise.all([call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:fields}),call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:fields})]);assert.ok(results.some(r=>r.status===201));assert.equal((await c.env.DB.prepare('SELECT COUNT(*) AS count FROM garments').first()).count,1);assert.equal(c.env.BUCKET.files.size,1)});
test('deleting preview during save cannot leave a new wardrobe image or row',async()=>{const c=await setup(),d=await draft(c);let arrived,release;const gate=new Promise(resolve=>{arrived=resolve}),put=c.env.BUCKET.put.bind(c.env.BUCKET);c.env.BUCKET.put=async(key,data,options)=>{if(key.startsWith('garments/')){arrived();await new Promise(resolve=>{release=resolve})}return put(key,data,options)};const saving=call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:fields});await gate;await call(c,`/api/imports/${d.id}`,{method:'DELETE'});release();assert.equal((await saving).status,409);assert.equal(c.env.BUCKET.files.size,0);assert.equal((await c.env.DB.prepare('SELECT COUNT(*) AS count FROM garments').first()).count,0)});
test('parallel metadata requests cannot exceed the pending-draft cap or leak staged images',async()=>{const c=await setup();for(let i=0;i<7;i++)await c.env.DB.prepare('INSERT INTO product_imports(id,user_id,product_json,images_json,status,created_at,expires_at) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),'alice','{}','[]','draft',new Date().toISOString(),Date.now()+1000000).run();const responses=await Promise.all([inspect(c),inspect(c)]);assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);assert.equal((await c.env.DB.prepare('SELECT COUNT(*) AS count FROM product_imports').first()).count,8);assert.equal(c.env.BUCKET.files.size,1)});
test('malformed unclosed scripts remain bounded and do not prevent metadata fallback',()=>{const product=parseProductHTML('<meta property="og:title" content="衬衫">'+'<script>'.repeat(10000),source);assert.equal(product.title,'衬衫')});

test('share text selects one supported link and rejects two different product links',()=>{
  const pasted='品牌说明 https://example.com/help 打开后看这件（'+source+'?utm_source=share）。';
  assert.equal(normalizeProductURL(pasted).href,source);
  assert.equal(normalizeProductURL('链接：'+source+'?utm_source=a, '+source+'?utm_source=b.').href,source);
  assert.throws(()=>normalizeProductURL(source+' https://item.jd.com/123.html'),{code:'AMBIGUOUS_PRODUCT_LINK'});
});

test('JD share redirects preserve resolver parameters and terminal share pages require capture',async()=>{
  const short='https://u.jd.com/example?share_token=x&from=friend';
  const jd='https://item.jd.com/123.html?sku=sku-2';
  const visited=[];
  const c=await setup(async url=>{
    visited.push(url);
    if(url===short)return new Response(null,{status:302,headers:{Location:jd+'&spmTag=tracking'}});
    return url===jd?page(html()):picture();
  });
  const response=await call(c,'/api/imports',{method:'POST',json:{url:'分享商品 '+short}});
  assert.equal(response.status,201);
  assert.equal((await response.json()).import.product.sourceURL,jd);
  assert.deepEqual(visited,[short,jd,image]);
  const terminal=await setup(async()=>page('<title>京东分享</title>'));
  const blocked=await call(terminal,'/api/imports',{method:'POST',json:{url:short}});
  assert.equal(blocked.status,422);
  assert.equal((await blocked.json()).code,'PRODUCT_CAPTURE_REQUIRED');
});

test('uses the linked SKU and preserves group metadata while excluding unrelated products',()=>{
  const skuURL=source+'?skuId=navy-m';
  const group={'@id':'#shirt','@type':'ProductGroup',name:'棉衬衫',url:source,brand:{name:'测试品牌'},hasVariant:[
    {'@type':'Product',sku:'red-s',name:'红色款',color:'红色',size:'S',offers:{price:'49',priceCurrency:'CNY'}},
    {'@id':'#navy'}
  ]};
  const selected={'@id':'#navy','@type':'Product',isVariantOf:{'@id':'#shirt'},sku:'navy-m',
    name:'海军蓝款',color:'蓝色',size:{name:'M'},image:{'@id':'#image'},offers:{'@id':'#offer'}};
  const graph=structured({'@graph':[
    {'@type':'Product',name:'推荐夹克',url:'https://www.uniqlo.com/recommended',offers:{price:1,priceCurrency:'CNY'}},
    {'@type':'ItemPage',mainEntity:{'@id':'#shirt'}},group,selected,
    {'@id':'#image','@type':'ImageObject',contentUrl:image},
    {'@id':'#offer','@type':'Offer',priceSpecification:{'@type':'UnitPriceSpecification',price:'79.90',priceCurrency:'CNY'}}
  ]});
  const product=parseProductHTML(graph,skuURL);
  assert.equal(product.title,'海军蓝款');
  assert.equal(product.brand,'测试品牌');
  assert.equal(product.color,'蓝色');
  assert.equal(product.displaySizes,'M');
  assert.equal(product.price,'79.90');
  assert.equal(product.currency,'CNY');
  assert.deepEqual(product.images,[image]);
  const any=parseProductHTML(graph,source);
  assert.equal(any.title,'棉衬衫');
  assert.equal(any.displaySizes,'S、M');
  assert.equal(any.price,null);
  assert.deepEqual(any.priceRange,{min:'49',max:'79.90'});
  const unknown=parseProductHTML(graph,source+'?skuId=unlisted');
  assert.equal(unknown.price,null);
  assert.equal(unknown.priceRange,null);
});

test('an offer SKU is selected when the product lists several offers on the same page',()=>{
  const product=parseProductHTML(structured({'@type':'Product',name:'衬衫',url:source,offers:[
    {sku:'a',price:'100',priceCurrency:'CNY'},{sku:'b',price:'120',priceCurrency:'CNY'}
  ]}),source+'?variant=b');
  assert.equal(product.price,'120');
  assert.equal(product.priceRange,null);
});

test('a same-origin canonical URL identifies the product on an alias page',()=>{
  const alias='https://www.uniqlo.com/share/shirt';
  const body=structured([{'@type':'Product',name:'推荐夹克',url:'https://www.uniqlo.com/recommended'},
    {'@type':'Product',name:'棉衬衫',url:source}]);
  assert.equal(parseProductHTML('<link rel="canonical" href="'+source+'">'+body,alias).title,'棉衬衫');
});

test('price ranges and page sizes survive saving, while unsafe price combinations stay blank',async()=>{
  const product={'@type':'Product',name:'衬衫',image,brand:'测试品牌',size:['S','M','M'],offers:{
    '@type':'AggregateOffer',lowPrice:'99',highPrice:'149',priceCurrency:'CNY'
  }};
  const c=await setup(async url=>url===image?picture():page(structured(product)));
  const d=await draft(c);
  assert.deepEqual(d.product.priceRange,{min:'99',max:'149'});
  assert.equal(d.product.price,null);
  assert.equal(d.product.displaySizes,'S、M');
  const response=await call(c,`/api/imports/${d.id}/commit`,{method:'POST',json:fields});
  assert.equal(response.status,201);
  const saved=(await response.json()).garment.source;
  assert.deepEqual(saved.priceRange,d.product.priceRange);
  assert.equal(saved.displaySizes,'S、M');
  assert.equal(saved.brand,'测试品牌');
  const mixed=parseProductHTML(structured({...product,offers:[{price:'9',priceCurrency:'USD'},{price:'18',priceCurrency:'CNY'}]}),source);
  assert.deepEqual([mixed.price,mixed.priceRange,mixed.currency],[null,null,null]);
  const partial=parseProductHTML(structured({...product,offers:{lowPrice:'99',priceCurrency:'CNY'}}),source);
  assert.deepEqual([partial.price,partial.priceRange],[null,null]);
  const incompleteGroup=parseProductHTML(structured({'@type':'ProductGroup',name:'衬衫',url:source,hasVariant:[
    {'@type':'Product',name:'红色款',offers:{price:'99',priceCurrency:'CNY'}},
    {'@type':'Product',name:'蓝色款'}
  ]}),source);
  assert.deepEqual([incompleteGroup.price,incompleteGroup.priceRange],[null,null]);
});

test('social metadata remains usable and does not borrow fields from recommended items',()=>{
  const other=structured({'@type':'Product',url:'https://www.uniqlo.com/other',name:'其他商品',image,offers:{price:1}});
  const product=parseProductHTML(other+'<meta property="og:title" content="衬衫 > 背心"><meta property="og:price:amount" content="0"><meta property="og:price:currency" content="CNY"><meta name="twitter:description" content="商品简介">',source);
  assert.equal(product.method,'网页分享信息');
  assert.equal(product.title,'衬衫 > 背心');
  assert.equal(product.price,'0');
  assert.equal(product.currency,'CNY');
  assert.equal(product.description,'商品简介');
  assert.deepEqual(product.images,[]);
  const incomplete=structured({'@type':'Product',name:'衬衫',offers:{availability:'InStock'}});
  const fallback=parseProductHTML(incomplete+'<meta property="product:price:amount" content="89"><meta property="product:price:currency" content="CNY">',source);
  assert.equal(fallback.price,'89');
  assert.equal(fallback.currency,'CNY');
});

test('a placeholder product detail title sends the user to screenshot import',()=>{
  for(const url of ['https://www.uniqlo.cn/product-detail.html?productCode=example','https://h.uniqlo.cn/product?pid=example']){
    assert.equal(normalizeProductURL(url).href,url);
    assert.throws(()=>parseProductHTML('<title>产品详情 - 优衣库网络旗舰店</title>',url),{code:'PRODUCT_CAPTURE_REQUIRED'});
  }
});

test('falls back to later image candidates, preserving signed URLs and rejecting non-images',async()=>{
  const bad=['a','b','c'].map(name=>`https://image.uniqlo.com/${name}.png`);
  const good=image+'?share_token=signature%2B&track=required';
  const visited=[];
  const c=await setup(async url=>{
    visited.push(url);
    if(url===source)return page(structured({'@type':'Product',name:'衬衫',image:[...bad,good]}));
    if(url===good)return new Response(png,{headers:{'Content-Type':'application/octet-stream'}});
    return new Response('not an image',{headers:{'Content-Type':'application/octet-stream'}});
  });
  const d=await draft(c);
  assert.deepEqual(visited,[source,...bad,good]);
  assert.equal(d.images.length,1);
  assert.equal(d.images[0].index,0);
  assert.equal((await call(c,d.images[0].url)).headers.get('Content-Type'),'image/png');
  assert.equal(c.env.BUCKET.files.size,1);
});

test('decodes legacy Chinese HTML with a meta charset and rejects JSON responses',async()=>{
  const gbk=Buffer.concat([Buffer.from('<meta charset="GBK"><title>'),Buffer.from('b3c4c9c0','hex'),Buffer.from('</title>')]);
  const c=await setup(async()=>new Response(gbk,{headers:{'Content-Type':'application/octet-stream'}}));
  assert.equal((await draft(c)).product.title,'衬衫');
  const wrong=await setup(async()=>new Response('{"title":"衬衫"}',{headers:{'Content-Type':'text/plain'}}));
  const rejected=await inspect(wrong);
  assert.equal(rejected.status,422);
  assert.equal((await rejected.json()).code,'PRODUCT_CAPTURE_REQUIRED');
});
