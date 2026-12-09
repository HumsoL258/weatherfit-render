const PRODUCT_SHOPS=['taobao.com','tmall.com','m.tb.cn','jd.com','yangkeduo.com','pinduoduo.com','uniqlo.com','uniqlo.cn','hm.com','zara.com','nike.com','adidas.com','adidas.com.cn','asos.com','mango.com','ssense.com','farfetch.com'];
const PRODUCT_SHORT_HOSTS=new Set(['m.tb.cn','u.jd.com']);
const PRODUCT_PAGE_HOSTS=new Set([...PRODUCT_SHOPS,...PRODUCT_SHOPS.map(host=>'www.'+host),...PRODUCT_SHORT_HOSTS,'item.taobao.com','item.m.taobao.com','h5.m.taobao.com','detail.tmall.com','detail.m.tmall.com','item.jd.com','item.m.jd.com','mobile.yangkeduo.com','h.uniqlo.cn','www2.hm.com','shop.mango.com']);
const PRODUCT_IMAGE_HOSTS=new Set([...PRODUCT_PAGE_HOSTS,'image.uniqlo.com','im.uniqlo.com','lp2.hm.com','image.hm.com','static.zara.net','static.nike.com','static.nikecdn.com','assets.adidas.com','images.asos-media.com','st.mngbcn.com','img.ssensemedia.com','cdn-images.farfetch-contents.com','uniqlo.scene7.com','img.pddpic.com','m.360buyimg.com']);
const PRODUCT_HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};
const PRODUCT_AGENT='WeatherFit/1.0 (+https://weatherfit-wardrobe-demo.luan15650276659.chatgpt.site/)';
class ProductError extends Error{constructor(status,message,code='IMPORT_ERROR'){super(message);this.status=status;this.code=code}}
const productJSON=(data,status=200)=>Response.json(data,{status,headers:PRODUCT_HEADERS});
const productRows=async(db,sql,...values)=>(await db.prepare(sql).bind(...values).all()).results||[];
const productParse=(value,fallback={})=>{try{return JSON.parse(value)}catch{return fallback}};
const productImageHost=host=>PRODUCT_IMAGE_HOSTS.has(host)||/^(?:img|gw|gd\d{1,2})\.alicdn\.com$/.test(host)||/^img\d{1,2}\.360buyimg\.com$/.test(host)||/^t\d{2}img\.yangkeduo\.com$/.test(host);
function productText(value,max=160){if(typeof value!=='string'&&typeof value!=='number')return '';return productEntities(String(value).slice(0,Math.max(max*4,2048)).replace(/<[^<>]*>/g,' ')).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max)}
function productEntities(text){return text.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi,(match,code)=>{if(code[0]==='#'){const value=code[1].toLowerCase()==='x'?parseInt(code.slice(2),16):parseInt(code.slice(1),10);return value>0&&value<=0x10ffff&&!(value>=0xd800&&value<=0xdfff)?String.fromCodePoint(value):''}return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '}[code.toLowerCase()]||match})}
function productURL(value,{image=false,base,manual=false}={}){
  let url;try{url=new URL(value,base)}catch{throw new ProductError(400,'请使用完整的 HTTPS 商品链接。','INVALID_PRODUCT_URL')}
  const host=url.hostname.toLowerCase();if(url.protocol!=='https:'||url.username||url.password||url.port&&url.port!=='443'||!host.includes('.')||/^[\d.]+$/.test(host)||host.includes(':')||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal'))throw new ProductError(400,'只支持公开网站的 HTTPS 链接。','INVALID_PRODUCT_URL');
  if(!manual&&!(image?productImageHost(host):PRODUCT_PAGE_HOSTS.has(host)))throw new ProductError(400,image?'商品图片来源暂不支持，请手动上传图片。':'此网站暂不支持自动读取，请使用手动上传商品图。','UNSUPPORTED_PRODUCT_SITE');
  url.hash='';
  // Preserve the URL sent by short-link resolvers and image CDNs, including signed query parameters.
  if(!image&&!PRODUCT_SHORT_HOSTS.has(host))for(const key of [...url.searchParams.keys()])if(/^(utm_|spm(?:tag)?$|scm$|from$|share_token$|share_id$|track|ref$)/i.test(key))url.searchParams.delete(key);
  return url;
}
export function normalizeProductURL(input,options={}){
  if(typeof input!=='string'||input.length>4096)throw new ProductError(400,'请粘贴有效的商品链接。','INVALID_PRODUCT_URL');
  const text=input.trim();
  if(options.image||options.base)return productURL(text,options);
  const matches=(text.match(/https:\/\/[^\s<>"'，。；、（）【】]+/gi)||[]).map(url=>url.replace(/[),.;!?\]}]+$/g,''));
  if(matches.length<2)return productURL(matches[0]||text,options);
  const accepted=new Map();
  for(const match of matches){
    try{const url=productURL(match,options);accepted.set(url.href,url)}catch{}
  }
  if(accepted.size===1)return accepted.values().next().value;
  if(!accepted.size)return productURL(matches[0],options);
  throw new ProductError(400,'分享文字中有多条可读取的链接，请只保留目标商品链接。','AMBIGUOUS_PRODUCT_LINK');
}
async function productBytes(response,max){if(Number(response.headers.get('Content-Length')||0)>max){await response.body?.cancel();throw new ProductError(413,'页面或图片过大，请手动上传 2MB 内的商品图。','IMPORT_TOO_LARGE')}const reader=response.body?.getReader();if(!reader)return new Uint8Array();let size=0;const parts=[];try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw new ProductError(413,'页面或图片过大，请手动上传 2MB 内的商品图。','IMPORT_TOO_LARGE')}parts.push(value)}}finally{reader.releaseLock()}const result=new Uint8Array(size);let offset=0;for(const part of parts){result.set(part,offset);offset+=part.length}return result}
async function productFetch(url,fetcher,image=false,signal=AbortSignal.timeout(image?7000:12000)){
  let current=normalizeProductURL(String(url),{image});
  for(let redirect=0;redirect<5;redirect++){
    let response;try{response=await fetcher(current.href,{method:'GET',redirect:'manual',signal,headers:{Accept:image?'image/jpeg,image/png,image/webp':'text/html,application/xhtml+xml','User-Agent':PRODUCT_AGENT}})}catch{throw new ProductError(504,'商品页面连接超时，请稍后重试或手动上传。','IMPORT_TIMEOUT')}
    if([301,302,303,307,308].includes(response.status)){const location=response.headers.get('Location');await response.body?.cancel();if(!location)throw new ProductError(502,'商品页跳转无效，请使用商品详情页链接。');current=normalizeProductURL(location,{image,base:current.href});continue}
    if(!response.ok){await response.body?.cancel();throw new ProductError(502,response.status===401||response.status===403||response.status===429?'商品网站限制自动读取或需要登录，请手动上传商品图。':'暂时无法读取商品页面，请确认链接后重试。','PRODUCT_FETCH_BLOCKED')}
    return {response,url:current};
  }throw new ProductError(502,'商品链接跳转过多，请使用商品详情页链接。','PRODUCT_REDIRECT_LIMIT');
}
function productAttributes(tag){
  const attrs=Object.create(null);
  const pattern=/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for(const match of tag.matchAll(pattern))attrs[match[1].toLowerCase()]=productEntities(match[2]??match[3]??match[4]??'');
  return attrs;
}
const productArray=value=>value==null?[]:Array.isArray(value)?value:[value];
const productHasType=(value,type)=>productArray(value?.['@type']).some(name=>
  typeof name==='string'&&name.split(/[\/#]/).at(-1)===type);
const productLabel=value=>value&&typeof value==='object'?value.name:value;

function productPageURL(value,base){
  if(typeof value!=='string'||!value.trim())return null;
  try{return normalizeProductURL(value,{base})}catch{return null}
}

function productPageData(html){
  const meta=new Map(),nodes=[],mainEntities=[],references=new Map();
  const add=(key,value)=>{
    if(!key||!value)return;
    const list=meta.get(key)||[];
    if(list.length<16)list.push(value);
    meta.set(key,list);
  };
  let title='',seen=0;
  function walk(value,group=null,depth=0){
    if(!value||typeof value!=='object'||depth>10||++seen>1500)return;
    if(Array.isArray(value)){
      for(const entry of value){if(seen>=1500)break;walk(entry,group,depth+1)}
      return;
    }
    const id=value['@id'];
    if(typeof id==='string'&&Object.keys(value).length>1)references.set(id,value);
    const isGroup=productHasType(value,'ProductGroup');
    if(isGroup||productHasType(value,'Product'))nodes.push({value,group});
    if(value.mainEntity){
      mainEntities.push(...productArray(value.mainEntity).slice(0,16));
      walk(value.mainEntity,null,depth+1);
    }
    walk(value['@graph'],group,depth+1);
    if(isGroup)walk(value.hasVariant,value,depth+1);
  }
  // Consume script and comment bodies without interpreting markup inside them.
  const tags=/<!--[\s\S]*?(?:-->|$)|<(script|style|template|textarea)\b([^>]{0,8192})>([\s\S]*?)(?:<\/\1\s*>|$)|<title\b[^>]*>([\s\S]*?)<\/title\s*>|<(meta|link)\b((?:"[^"]*"|'[^']*'|[^'"<>]){0,8192})>/gi;
  for(const match of html.matchAll(tags)){
    const [,rawTag,attributes,body,heading,rawMeta,rawAttrs]=match;
    if(rawTag){
      if(rawTag.toLowerCase()!=='script'||body.length>500000||seen>=1500)continue;
      if(productAttributes(attributes).type?.toLowerCase()!=='application/ld+json')continue;
      try{walk(JSON.parse(body.trim().replace(/^<!--\s*|\s*-->$/g,'')))}catch{}
    }else if(heading!==undefined){
      title||=heading;
    }else if(rawMeta){
      const attrs=productAttributes(rawAttrs),value=attrs.content||attrs.href;
      add((attrs.property||attrs.name||'').toLowerCase(),value);
      for(const key of (attrs.itemprop||'').toLowerCase().split(/\s+/))add('itemprop:'+key,value);
      if(rawMeta.toLowerCase()==='link'){
        const rel=(attrs.rel||'').toLowerCase().split(/\s+/);
        if(rel.includes('image_src'))add('image_src',attrs.href);
        if(rel.includes('canonical'))add('canonical',attrs.href);
      }
    }
  }
  return {meta,nodes,title,mainEntities,resolve:value=>references.get(typeof value==='string'?value:value?.['@id'])||value};
}

function productSelectors(url){
  return [...url.searchParams].filter(([key,value])=>/^(sku(?:id)?|variant(?:id)?)$/i.test(key)&&value).map(([,value])=>value);
}

function productSelect(data,pageURL,socialTitle){
  const page=productPageURL(pageURL,pageURL)||new URL(pageURL);
  const selectors=productSelectors(page);
  const urlFor=value=>productPageURL(value,pageURL);
  const declaredCanonical=urlFor(data.meta.get('canonical')?.[0]||data.meta.get('og:url')?.[0]);
  const canonical=declaredCanonical?.origin===page.origin&&declaredCanonical.pathname!=='/'?declaredCanonical:null;
  const main=new Set(data.mainEntities.map(data.resolve));
  const nodes=[...new Map(data.nodes.map(node=>[node.value,node])).values()];
  const rootCount=nodes.filter(node=>!node.group).length;
  const productNodes=new Set(nodes.map(node=>node.value));
  const ranked=nodes.map(node=>{
    const {value,group}=node;
    const url=urlFor(value.url);
    const offers=productArray(value.offers).slice(0,25).map(data.resolve);
    const matchingOffers=offers.filter(offer=>
      selectors.includes(String(offer?.sku??''))||urlFor(offer?.url)?.href===page.href);
    const selected=selectors.includes(String(value.sku??''));
    const exact=url?.href===page.href;
    const matchesPage=url&&url.origin===page.origin&&url.pathname.replace(/\/$/,'')===page.pathname.replace(/\/$/,'');
    const related=group||data.resolve(value.isVariantOf);
    const titleMatches=Boolean(socialTitle&&productText(value.name,180)===socialTitle);
    let score=0;
    if(selected)score=100;
    else if(exact)score=80;
    else if(main.has(value)&&(!related||!selectors.length))score=60;
    else if(!selectors.length&&canonical&&url?.href===canonical.href)score=55;
    else if(matchesPage&&!related&&(!selectors.length||productHasType(value,'ProductGroup')))score=50;
    else if(titleMatches&&!related&&!url)score=40;
    else if(!url&&!related&&rootCount===1)score=20;
    if(selectors.length&&matchingOffers.length)score=Math.max(score,90);
    if(related&&!exact&&!selectors.length&&productNodes.has(related)&&!main.has(value))score=0;
    return {value,group:related,offers:selectors.length&&matchingOffers.length?matchingOffers:offers,score,
      matchesSelection:selected||matchingOffers.length>0||exact&&!productHasType(value,'ProductGroup')};
  }).filter(node=>node.score>0).sort((a,b)=>b.score-a.score);
  const best=ranked[0];
  if(!best||ranked[1]?.score===best.score)return null;
  return best;
}

function productPricing(offers,defaultCurrency,resolve){
  const amount=value=>{
    const text=String(value??'').trim();
    return /^\d{1,10}(?:\.\d{1,4})?$/.test(text)?text:null;
  };
  const currencyCode=value=>/^[A-Z]{3}$/.test(String(value??'').trim().toUpperCase())?String(value).trim().toUpperCase():null;
  const prices=[];
  for(const offer of offers.slice(0,24)){
    if(!offer||typeof offer!=='object')continue;
    const currency=currencyCode(offer.priceCurrency||defaultCurrency);
    const price=amount(offer.price);
    if(price!==null){prices.push({min:price,max:price,currency});continue}
    const min=amount(offer.lowPrice),max=amount(offer.highPrice);
    if(min!==null&&max!==null&&Number(min)<=Number(max)){
      prices.push({min,max,currency});
      continue;
    }
    const specifications=productArray(offer.priceSpecification).slice(0,4).map(resolve);
    if(specifications.length===1&&!specifications[0]?.priceType){
      const spec=specifications[0],unitPrice=amount(spec?.price);
      if(unitPrice!==null)prices.push({min:unitPrice,max:unitPrice,currency:currencyCode(spec.priceCurrency)||currency});
    }
  }
  const missing={price:null,currency:null,priceRange:null};
  if(!prices.length||prices.length!==offers.length||new Set(prices.map(price=>price.currency)).size!==1)return missing;
  const {currency}=prices[0];
  const min=prices.reduce((lowest,price)=>Number(price.min)<Number(lowest)?price.min:lowest,prices[0].min);
  const max=prices.reduce((highest,price)=>Number(price.max)>Number(highest)?price.max:highest,prices[0].max);
  if(Number(min)===Number(max))return {...missing,price:min,currency};
  return currency?{...missing,currency,priceRange:{min,max}}:missing;
}

export function parseProductHTML(html,pageURL){
  if(typeof html!=='string'||html.length>2500000)throw new ProductError(413,'商品页面过大。');
  const host=new URL(pageURL).hostname;
  const data=productPageData(html);
  const first=key=>data.meta.get(key)?.[0]||'';
  const socialTitle=productText(first('og:title')||first('twitter:title'),180);
  const pageTitle=productText(data.title,180);
  const challenge=/captcha|access denied|robot check|just a moment|验证码|安全验证|访问受限|请登录|登录淘宝|登录京东/i;
  if(challenge.test(pageTitle||socialTitle))throw new ProductError(422,'该页面需要登录或验证，请打开商品展示页并上传截图或单件商品图。','PRODUCT_METADATA_MISSING');
  const selected=productSelect(data,pageURL,socialTitle);
  const product=selected?.value||{},group=selected?.group||{};
  const title=productText(product.name||group.name||socialTitle||pageTitle,180);
  const jdStorefront=['item.jd.com','item.m.jd.com'].includes(host)&&/^京东\s*(?:[（(]JD\.COM[）)])?\s*(?:[-—－:：]|$)/i.test(title);
  const placeholder=/^(?:商品详情|产品详情|product details?)\s*(?:[-—－|｜:：]|$)/i.test(title);
  if(PRODUCT_SHORT_HOSTS.has(host)||(!selected&&(jdStorefront||placeholder)))throw new ProductError(422,'链接未返回目标商品详情。请在购物 App 打开商品，并上传带商品名称和图片的截图。','PRODUCT_CAPTURE_REQUIRED');
  if(!title||challenge.test(title))throw new ProductError(422,'没有读取到商品信息，请打开商品展示页并上传截图或单件商品图。','PRODUCT_METADATA_MISSING');
  const images=[];
  function addImages(values){
    for(const value of productArray(values).slice(0,16)){
      const entry=data.resolve(value);
      const raw=entry&&typeof entry==='object'?entry.contentUrl||entry.url:entry;
      if(typeof raw!=='string'||!raw.trim()||images.length>=6)continue;
      try{
        const url=normalizeProductURL(raw,{image:true,base:pageURL}).href;
        if(!images.includes(url))images.push(url);
      }catch{}
    }
  }
  addImages(product.image);
  for(const key of ['og:image:secure_url','og:image','twitter:image','twitter:image:src','image_src'])addImages(data.meta.get(key));
  addImages(group.image);
  if(!data.nodes.length)addImages(data.meta.get('itemprop:image'));
  const publicCurrency=first('product:price:currency')||first('og:price:currency');
  const fallbackOffer={price:first('product:price:amount')||first('og:price:amount')||(!data.nodes.length&&first('itemprop:price')),priceCurrency:publicCurrency||(!data.nodes.length&&first('itemprop:pricecurrency'))};
  let offers=selected?.offers||[];
  if(productHasType(product,'ProductGroup')&&!offers.length){
    const variants=productArray(product.hasVariant);
    if(variants.length<=24)offers=variants.flatMap(variant=>{
      const variantOffers=productArray(data.resolve(variant)?.offers);
      return variantOffers.length&&variantOffers.length<=24?variantOffers.map(data.resolve):[null];
    });
  }
  const unconfirmedSelection=productSelectors(new URL(pageURL)).length>0&&data.nodes.length>0&&!selected?.matchesSelection;
  if(unconfirmedSelection)offers=[];
  else if(!selected?.group&&!productHasType(product,'ProductGroup')&&!offers.some(offer=>offer&&(offer.price!=null||offer.lowPrice!=null||offer.highPrice!=null||offer.priceSpecification!=null)))offers=[fallbackOffer];
  const pricing=productPricing(offers,publicCurrency,data.resolve);
  const sizes=product.size??(productHasType(product,'ProductGroup')&&!unconfirmedSelection?
    productArray(product.hasVariant).slice(0,24).flatMap(variant=>productArray(data.resolve(variant)?.size)):
    !selected&&!data.nodes.length?data.meta.get('itemprop:size'):null);
  const displaySizes=productText([...new Set(productArray(sizes).slice(0,24).map(size=>productText(productLabel(data.resolve(size)),24)).filter(Boolean))].join('、'),120);
  const warnings=[];
  if(!selected)warnings.push('此页面没有可确认的 Product 结构化信息，请核对是否为目标商品。');
  if(!pricing.price&&!pricing.priceRange)warnings.push('未读取到价格。');
  if(!images.length)warnings.push('未读取到可下载的商品图，可手动上传。');
  return {title,description:productText(product.description||group.description||first('og:description')||first('twitter:description')||first('description'),600),
    color:productText(product.color||first('product:color')||(!data.nodes.length&&first('itemprop:color')),15),
    brand:productText(productLabel(data.resolve(product.brand||group.brand))||first('product:brand')||(!data.nodes.length&&first('itemprop:brand')),80),
    ...pricing,displaySizes,images,method:selected?'JSON-LD Product':'网页分享信息',warnings,sourceURL:pageURL,sourceHost:host,fetchedAt:new Date().toISOString()};
}
async function productPageHTML(response){
  const type=response.headers.get('Content-Type')||'';
  const mime=type.split(';')[0].trim().toLowerCase();
  if(mime&&!['text/html','application/xhtml+xml','text/plain','application/octet-stream'].includes(mime)){
    await response.body?.cancel();
    throw new ProductError(422,'链接未返回商品网页，请使用商品详情页链接。','PRODUCT_CAPTURE_REQUIRED');
  }
  let bytes;
  try{bytes=await productBytes(response,2*1024*1024)}catch(error){
    if(error instanceof ProductError)throw error;
    const timedOut=error?.name==='AbortError'||error?.name==='TimeoutError';
    throw new ProductError(timedOut?504:502,'商品页面读取中断，请稍后重试或手动上传。',timedOut?'IMPORT_TIMEOUT':'PRODUCT_READ_INTERRUPTED');
  }
  const prefix=new TextDecoder('latin1').decode(bytes.subarray(0,8192));
  const declared=type.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1];
  let metaCharset;
  for(const match of prefix.matchAll(/<meta\b[^>]{0,1024}>/gi)){
    const attrs=productAttributes(match[0]);
    const legacy=attrs['http-equiv']?.toLowerCase()==='content-type'&&attrs.content?.match(/charset\s*=\s*([\w-]+)/i)?.[1];
    metaCharset=attrs.charset||legacy;
    if(metaCharset)break;
  }
  const bom=bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':
    bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf?'utf-8':null;
  let html;
  for(const encoding of [bom,declared,metaCharset,'utf-8']){
    if(!encoding)continue;
    try{html=new TextDecoder(encoding).decode(bytes);break}catch{}
  }
  const htmlType=mime==='text/html'||mime==='application/xhtml+xml';
  const markup=htmlType?/^\s*</:/^\s*(?:<\?xml\b|<!doctype\s+html\b|<!--|<(?:html|head|body|meta|title|script|link)\b)/i;
  if(!markup.test(html)){
    throw new ProductError(422,'链接未返回商品网页，请使用商品详情页链接。','PRODUCT_CAPTURE_REQUIRED');
  }
  return html;
}

function productMime(bytes,type,allowGeneric=false){
  const mime=(type||'').split(';')[0].trim().toLowerCase();
  const permits=expected=>mime===expected||allowGeneric&&(!mime||mime==='application/octet-stream');
  if(permits('image/png')&&[137,80,78,71,13,10,26,10].every((byte,index)=>bytes[index]===byte))return 'image/png';
  if(permits('image/jpeg')&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(permits('image/webp')&&new TextDecoder().decode(bytes.subarray(0,4))==='RIFF'&&new TextDecoder().decode(bytes.subarray(8,12))==='WEBP')return 'image/webp';
  throw new ProductError(422,'商品图不是有效的 JPG、PNG 或 WebP 图片，请手动上传。','PRODUCT_IMAGE_INVALID');
}
function productPublic(row){
  const product=productParse(row.product_json);
  const images=row.status==='draft'?productParse(row.images_json,[]).map((i,index)=>({index,url:`/api/imports/${row.id}/images/${index}`,capture:i.capture===true})):[];
  return {id:row.id,product,status:row.status,garmentId:row.garment_id,createdAt:row.created_at,expiresAt:row.expires_at,images:images.filter(i=>!i.capture),capture:images.find(i=>i.capture)||null};
}
async function productOwned(db,userId,id){const row=await db.prepare('SELECT * FROM product_imports WHERE id=? AND user_id=?').bind(id,userId).first();if(!row)throw new ProductError(404,'导入记录不存在或不属于当前账号。');return row}
async function productImageSource(env,userId,importId,imageIndex,analysis){
  const row=await env.DB.prepare("SELECT * FROM product_imports WHERE id=? AND user_id=? AND status='draft'")
    .bind(importId,userId).first();
  if(!row||row.expires_at<=Date.now())return null;
  const images=productParse(row.images_json,[]),captureIndex=analysis?images.findIndex(i=>i.capture):-1;
  const index=captureIndex<0?imageIndex:captureIndex,image=images[index];
  if(!analysis&&image?.capture)return null;
  const object=image&&await env.BUCKET.get(image.key);
  if(!object)return null;
  const product=productParse(row.product_json);
  return {body:object.body,mime:image.mime,title:product.recognized?.title||product.title,index,capture:image.capture===true,text:image.capture||product.method==='手动补充'?product.captureText||'':''};
}
export const productTryonSource=(env,userId,id,index)=>productImageSource(env,userId,id,index,false);
export const productAnalysisSource=(env,userId,id,index)=>productImageSource(env,userId,id,index,true);
async function productUpload(file){
  if(file===null)return null;
  if(typeof file==='string'||!file.size||file.size>2*1024*1024)throw new ProductError(400,'每张截图或商品图须小于 2 MB。');
  const bytes=new Uint8Array(await file.arrayBuffer());return {bytes,mime:productMime(bytes,file.type)};
}
async function productForm(request,max){
  const raw=await productBytes(request,max);
  try{return await new Request(request.url,{method:'POST',headers:request.headers,body:raw}).formData()}
  catch{throw new ProductError(400,'无法读取上传的图片，请重新选择。')}
}
async function productDelete(env,row){await env.DB.prepare("UPDATE product_imports SET status='deleting' WHERE id=? AND user_id=?").bind(row.id,row.user_id).run();const results=await Promise.allSettled(productParse(row.images_json,[]).map(i=>env.BUCKET.delete(i.key)));if(results.some(r=>r.status==='rejected'))throw new ProductError(503,'图片清理暂未完成，请重试删除记录。');await env.DB.prepare('DELETE FROM product_imports WHERE id=? AND user_id=?').bind(row.id,row.user_id).run()}
async function productExpire(env,userId){const rows=await productRows(env.DB,"SELECT * FROM product_imports WHERE user_id=? AND (status IN ('draft','saving','deleting') AND expires_at < ?)",userId,Date.now());for(const row of rows)await productDelete(env,row)}
export async function handleProducts(request,env,{user,fetcher,bodyJSON,limit,publicGarment}){
  const url=new URL(request.url);if(!url.pathname.startsWith('/api/imports'))return null;const db=env.DB;
  try{
    if(url.pathname==='/api/imports'&&request.method==='GET'){await productExpire(env,user.id);return productJSON({imports:(await productRows(db,'SELECT * FROM product_imports WHERE user_id=? ORDER BY created_at DESC LIMIT 25',user.id)).map(productPublic),supportedSites:PRODUCT_SHOPS})}
    if(url.pathname==='/api/imports'&&request.method==='POST'){
      await limit(db,user.id,'product-import',8);await productExpire(env,user.id);const count=await db.prepare("SELECT COUNT(*) AS count FROM product_imports WHERE user_id=? AND status IN ('draft','saving')").bind(user.id).first();if(count.count>=8)throw new ProductError(409,'已有 8 条待确认商品，请先保存或删除部分记录。');const total=await db.prepare('SELECT COUNT(*) AS count FROM product_imports WHERE user_id=?').bind(user.id).first();if(total.count>=100)throw new ProductError(409,'已保存 100 条导入记录，请先删除不需要的记录。');
      let product,uploads=[];
      if(request.headers.get('Content-Type')?.startsWith('multipart/form-data')){
        const form=await productForm(request,4*1024*1024+24000),source=normalizeProductURL(form.get('url'),{manual:true});
        const photo=await productUpload(form.get('image')),capture=await productUpload(form.get('capture'));
        if(!photo&&!capture)throw new ProductError(400,'请上传商品展示页截图或单件商品图。');
        if(photo)uploads.push(photo);
        if(capture)uploads.push({...capture,capture:true});
        const captureText=productText(form.get('text'),1600);
        product={title:productText(form.get('title'),180)||'待识别商品',captureText,description:'',color:'',brand:'',price:null,currency:null,images:[],method:capture?'商品页截图':'手动补充',warnings:[],sourceURL:source.href,sourceHost:source.hostname,fetchedAt:new Date().toISOString()};
      }else{
        const input=await bodyJSON(request);
        const fetched=await productFetch(normalizeProductURL(input.url),fetcher);
        product=parseProductHTML(await productPageHTML(fetched.response),fetched.url.href);
      }
      const id=crypto.randomUUID(),stored=[],warnings=[...product.warnings];
      try{
        if(uploads.length){for(const [index,image] of uploads.entries()){const key=`product-imports/${id}/${index}`;await env.BUCKET.put(key,image.bytes,{httpMetadata:{contentType:image.mime}});stored.push({key,mime:image.mime,...(image.capture?{capture:true}:{})})}}
        else{
          const imageDeadline=AbortSignal.timeout(7000);
          let failed=false;
          for(let offset=0;offset<product.images.length&&stored.length<3&&!imageDeadline.aborted;){
            const candidates=product.images.slice(offset,offset+3-stored.length);
            const results=await Promise.allSettled(candidates.map(async(source,index)=>{
              const {response}=await productFetch(source,fetcher,true,imageDeadline);
              const bytes=await productBytes(response,2*1024*1024);
              const mime=productMime(bytes,response.headers.get('Content-Type'),true);
              const key=`product-imports/${id}/${offset+index}`;
              await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:mime}});
              return {key,mime};
            }));
            offset+=candidates.length;
            for(const result of results){
              if(result.status==='fulfilled')stored.push(result.value);
              else failed=true;
            }
          }
          if(failed&&stored.length<3)warnings.push(stored.length?'部分商品图未能下载，仍可使用已读取的图片。':'未能下载商品图，可先查看已读取的信息，再手动上传图片。');
        }
        const metadata={...product,images:undefined,warnings:[...new Set(warnings)]};
        const inserted=await db.prepare("INSERT INTO product_imports(id,user_id,product_json,images_json,status,created_at,expires_at) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM product_imports WHERE user_id=? AND status IN ('draft','saving')) < 8 AND (SELECT COUNT(*) FROM product_imports WHERE user_id=?) < 100").bind(id,user.id,JSON.stringify(metadata),JSON.stringify(stored),'draft',new Date().toISOString(),Date.now()+86400000,user.id,user.id).run();if(!inserted.meta.changes)throw new ProductError(409,'待确认商品或导入记录已达上限，请先整理。');return productJSON({import:productPublic(await productOwned(db,user.id,id))},201);
      }catch(error){await Promise.allSettled(stored.map(i=>env.BUCKET.delete(i.key)));throw error}
    }
    const match=url.pathname.match(/^\/api\/imports\/([a-f0-9-]{36})(?:\/(commit|photo|apply-analysis|images\/\d))?$/);if(match){const row=await productOwned(db,user.id,match[1]);
      if(!match[2]&&request.method==='GET')return productJSON({import:productPublic(row)});
      if(!match[2]&&request.method==='DELETE'){await productDelete(env,row);return productJSON({ok:true})}
      if(match[2]?.startsWith('images/')&&request.method==='GET'){if(row.status!=='draft'||row.expires_at<Date.now())throw new ProductError(404,'预览已过期，请重新读取商品。');const image=productParse(row.images_json,[])[Number(match[2].slice(7))];if(!image)throw new ProductError(404,'预览图片不存在。');const object=await env.BUCKET.get(image.key);if(!object)throw new ProductError(404,'预览图片不存在。');return new Response(object.body,{headers:{...PRODUCT_HEADERS,'Content-Type':image.mime}})}
      if(['photo','apply-analysis'].includes(match[2])&&request.method==='POST'){
        if(row.status!=='draft'||row.expires_at<=Date.now())throw new ProductError(409,'草稿已保存或过期，请重新导入。');
        const images=productParse(row.images_json,[]);
        if(match[2]==='photo'){
          if(images.some(i=>!i.capture))throw new ProductError(409,'已有商品图，请在预览中选择。');
          await limit(db,user.id,'product-photo',12);
          const form=await productForm(request,2*1024*1024+16000),photo=await productUpload(form.get('image'));
          if(!photo)throw new ProductError(400,'请选择一张单件商品图。');
          const key=`product-imports/${row.id}/${crypto.randomUUID()}`;
          await env.BUCKET.put(key,photo.bytes,{httpMetadata:{contentType:photo.mime}});
          try{
            const changed=await db.prepare("UPDATE product_imports SET images_json=? WHERE id=? AND user_id=? AND status='draft' AND expires_at>? AND images_json=?").bind(JSON.stringify([...images,{key,mime:photo.mime}]),row.id,user.id,Date.now(),row.images_json).run();
            if(!changed.meta.changes)throw new ProductError(409,'草稿已更新，请刷新。');
          }catch(error){await env.BUCKET.delete(key);throw error}
        }else{
          const {jobId}=await bodyJSON(request);
          if(typeof jobId!=='string'||!/^[a-f0-9-]{36}$/.test(jobId))throw new ProductError(400,'识别任务标识无效。');
          const job=await db.prepare("SELECT request_json,result_json FROM ai_jobs WHERE id=? AND user_id=? AND kind='analyze' AND status='succeeded'").bind(jobId,user.id).first();
          const analysis=productParse(job?.request_json).productAnalysis,result=productParse(job?.result_json);
          if(analysis?.importId!==row.id||!result.productInfo||!images[analysis.imageIndex])throw new ProductError(404,'没有找到这件商品的识别结果。');
          const product=productParse(row.product_json);
          const recognized={...result.productInfo,category:result.category,name:result.name,color:result.color,style:result.style,imageIndex:analysis.imageIndex};
          const changed=await db.prepare("UPDATE product_imports SET product_json=? WHERE id=? AND user_id=? AND status='draft' AND expires_at>?").bind(JSON.stringify({...product,recognized}),row.id,user.id,Date.now()).run();
          if(!changed.meta.changes)throw new ProductError(409,'草稿已更新，请刷新。');
        }
        return productJSON({import:productPublic(await productOwned(db,user.id,row.id))});
      }
      if(match[2]==='commit'&&request.method==='POST'){
        if(row.status==='saved'){const garment=row.garment_id?await db.prepare('SELECT * FROM garments WHERE id=? AND user_id=?').bind(row.garment_id,user.id).first():null;if(!garment)throw new ProductError(409,'这条记录已保存过，关联衣物现已删除。请重新导入。');return productJSON({garment:publicGarment(garment),alreadySaved:true})}
        if(row.status!=='draft')throw new ProductError(409,'这条商品正在保存或删除，请稍后刷新。');if(row.expires_at<Date.now())throw new ProductError(410,'预览已过期，请重新读取商品。');
        const input=await bodyJSON(request),name=productText(input.name,41),color=productText(input.color,16);if(!name||name.length>40||!color||color.length>15||!['上装','下装','外套','鞋履','套装'].includes(input.category)||![1,2,3,4].includes(Number(input.warmth))||!['百搭','简约自然','活力休闲','经典质感'].includes(input.style)||typeof input.owned!=='boolean')throw new ProductError(400,'请核对衣物名称、分类、颜色、厚薄及是否已拥有。');const images=productParse(row.images_json,[]);if(!Number.isInteger(input.imageIndex)||!images[input.imageIndex]||images[input.imageIndex].capture)throw new ProductError(400,'请先选择一张单件商品图。');
        const claimed=await db.prepare("UPDATE product_imports SET status='saving' WHERE id=? AND user_id=? AND status='draft'").bind(row.id,user.id).run();if(!claimed.meta.changes)throw new ProductError(409,'商品正在保存，请稍后刷新。');
        const image=images[input.imageIndex],id=crypto.randomUUID(),key=`garments/${id}`,product=productParse(row.product_json),now=new Date().toISOString();let committed=false;
        try{
          const object=await env.BUCKET.get(image.key);if(!object)throw new ProductError(404,'商品图片已失效，请重新读取。');const bytes=object.arrayBuffer?await object.arrayBuffer():await new Response(object.body).arrayBuffer();await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:image.mime}});
          const source={url:product.sourceURL,title:product.recognized?.title||product.title,price:product.price,currency:product.currency,fetchedAt:product.fetchedAt,method:product.method,
            ...(product.priceRange?{priceRange:product.priceRange}:{}),
            brand:product.brand||product.recognized?.brand||'',
            displayPrice:product.recognized?.priceText||'',
            displaySizes:product.displaySizes||product.recognized?.sizeText||''};
          const results=await db.batch([db.prepare("INSERT INTO garments(id,user_id,name,category,color,warmth,style,status,image_key,mime,created_at,source_json) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM garments WHERE user_id=?) < 100 AND EXISTS(SELECT 1 FROM product_imports WHERE id=? AND user_id=? AND status='saving')").bind(id,user.id,name,input.category,color,Number(input.warmth),input.style,input.owned?'可穿':'待购',key,image.mime,now,JSON.stringify(source),user.id,row.id,user.id),db.prepare("UPDATE product_imports SET status='saved',garment_id=? WHERE id=? AND user_id=? AND status='saving' AND EXISTS(SELECT 1 FROM garments WHERE id=? AND user_id=?)").bind(id,row.id,user.id,id,user.id)]);
          if(!results[0].meta.changes)throw new ProductError(409,'衣橱已满或导入记录已删除，请刷新后重试。');committed=true;
          const cleanup=await Promise.allSettled(images.map(i=>env.BUCKET.delete(i.key)));
          const {captureText,...metadata}=product;
          await db.prepare('UPDATE product_imports SET product_json=?,images_json=? WHERE id=? AND user_id=?').bind(JSON.stringify(metadata),cleanup.every(r=>r.status==='fulfilled')?'[]':row.images_json,row.id,user.id).run();
          return productJSON({garment:publicGarment(await db.prepare('SELECT * FROM garments WHERE id=? AND user_id=?').bind(id,user.id).first())},201);
        }catch(error){if(!committed){await env.BUCKET.delete(key);await db.prepare("UPDATE product_imports SET status='draft' WHERE id=? AND user_id=? AND status='saving'").bind(row.id,user.id).run()}throw error}
      }
    }throw new ProductError(404,'商品导入接口不存在。');
  }catch(error){if(error instanceof ProductError)return productJSON({error:error.message,code:error.code},error.status);throw error}
}
