'use strict';
const market={imports:[],activeId:/^#import\/([a-f0-9-]{36})$/.exec(location.hash)?.[1]||'',url:'',busy:false,error:'',manualFile:null,captureFile:null,manualText:'',manualURL:'',manualTitle:'',manualOpen:false,fields:{},loading:false};
function productPrice(product){const value=product.price!=null?product.price:product.priceRange?`${product.priceRange.min}–${product.priceRange.max}`:null;return value!=null?`${product.currency||'币种未标注'} ${value}`:'未读取到价格'}
function productSourceURL(value){try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:''}catch{return ''}}
function productCategory(title=''){if(/鞋|sneaker|shoe|boot/i.test(title))return '鞋履';if(/套装|连衣裙|连体|jumpsuit|dress/i.test(title))return '套装';if(/外套|大衣|夹克|风衣|coat|jacket/i.test(title))return '外套';if(/裤|半身裙|trouser|pant|skirt|jean/i.test(title))return '下装';return '上装'}
function productSelect(row){const p=row.product,a=p.recognized;market.activeId=row.id;market.fields={name:(a?.name||p.title).slice(0,40),category:a?.category||productCategory(p.title),color:a?.color||p.color||'',warmth:'2',style:a?.style||'百搭',owned:false,imageIndex:row.images[0]?.index??0}}
async function loadMarket(){market.imports=(await api('/api/imports')).imports;if(market.activeId&&!market.imports.some(i=>i.id===market.activeId))market.activeId='';const current=productDraft();if(current&&market.fields.name===undefined)productSelect(current)}
function productRender(){if(route==='import'&&!state.loading&&state.user)render()}
function productDraft(){return market.imports.find(row=>row.id===market.activeId&&row.status==='draft')}
function productDraftFields(form){const data=new FormData(form);return {name:data.get('name'),category:data.get('category'),color:data.get('color'),warmth:data.get('warmth'),style:data.get('style'),owned:data.get('owned')==='on',imageIndex:Number(data.get('imageIndex'))}}
const PRODUCT_TRYON_KINDS=['上装','外套','下装','套装'];
function productTryonDialog(row,imageIndex,category){
  const image=row.images.find(item=>item.index===imageIndex);
  if(row.status!=='draft'||row.expiresAt<=Date.now()||!image)throw new Error('商品预览已过期，请重新读取商品或补图。');
  if(!PRODUCT_TRYON_KINDS.includes(category))throw new Error('商品试衣支持上装、外套、下装和连衣裙，请先核对分类。');
  openDialog(`${dialogHead('<span id="product-tryon-heading">试穿这件商品</span>')}<form id="product-tryon-form" data-import-id="${row.id}" data-image-index="${imageIndex}">
    <div class="product-tryon-source">
      <img src="${image.url}" alt="已选商品图">
      <div><strong>${esc(row.product.title)}</strong><p class="field-help">商品图 ${imageIndex+1}</p></div>
    </div>
    <label for="product-tryon-category">核对试衣分类</label>
    <select class="input" id="product-tryon-category">${options(PRODUCT_TRYON_KINDS,category)}</select>
    <label for="product-tryon-photo">你的正面站立照</label>
    <input class="input" id="product-tryon-photo" type="file" accept="image/jpeg,image/png,image/webp" required>
    <p class="field-help">请使用双手可见、与身体分开的清晰照片。任务结束后会清理临时照片，结果保存在当前账号。</p>
    ${studioConsent('product-tryon-consent','我有权使用这两张照片，同意临时上传并交给已配对电脑处理。')}
    <p class="field-help" id="product-tryon-status" role="status">${studio.capability?.online?'提交后可以在“照片试衣任务”查看进度。':'当前电脑未领取任务，提交后会排队。'}</p>
    <button class="button primary block" type="submit">生成试穿效果</button>
  </form>`,{labelledBy:'product-tryon-heading'});
  $('#product-tryon-consent').required=true;
}
async function productRetryTryon(product){
  try{
    const {import:row}=await api(`/api/imports/${product.importId}`);
    productTryonDialog(row,product.imageIndex,product.category);
  }catch(error){
    if(error.status&&error.status!==404&&error.status!==410)throw error;
    navigate('import');
    toast('请重新读取商品并选择本人照片。');
  }
}
document.addEventListener('submit',event=>{
  const form=event.target;
  if(form.id!=='product-tryon-form')return;
  event.preventDefault();
  action(async()=>{
    if(!$('#product-tryon-consent').checked)throw new Error('请确认这两张照片的处理方式。');
    const submit=form.querySelector('[type=submit]'),status=$('#product-tryon-status');
    submit.disabled=true;
    status.textContent='正在上传照片…';
    try{
      const category=$('#product-tryon-category').value;
      const file=await studioPreparePhoto($('#product-tryon-photo').files[0]);
      await studioCreate('tryon',{file,consent:true,product:{
        importId:form.dataset.importId,imageIndex:Number(form.dataset.imageIndex),category
      }});
      studio.tasksExpanded.fitting=true;
      if(form.isConnected&&$('#dialog').open)$('#dialog').close();
      navigate('fitting');
      toast('商品试衣已提交，可在照片试衣任务查看。');
    }catch(error){
      status.textContent=error.message;
      throw error;
    }finally{submit.disabled=false}
  });
});
function productPreview(row){const p=row.product,a=p.recognized,f=market.fields,image=row.images.find(i=>i.index===Number(f.imageIndex))||row.images[0],hasPrice=p.price!=null||p.priceRange;return `<section class="product-preview panel" aria-label="确认商品信息"><div class="product-image-column">${image?`<img class="product-main-image" src="${image.url}" alt="${esc(a?.title||p.title)}的商品图"><fieldset class="product-image-picker"><legend>选择商品图</legend>${row.images.map(i=>`<label><input type="radio" name="productPreviewImage" value="${i.index}" ${Number(f.imageIndex)===i.index?'checked':''}><img src="${i.url}" alt="商品图 ${i.index+1}" loading="lazy"></label>`).join('')}</fieldset>`:`<div class="product-image-empty">${row.capture?`<img class="product-capture-image" src="${row.capture.url}" alt="用于识别的商品展示页截图">`:`${icon('camera')}<h3>等待商品图</h3>`}</div>`}</div><div class="product-confirm"><h2>确认商品</h2><p class="product-title">${esc(a?.title||p.title)}</p><p class="product-reference-price">${esc(hasPrice?productPrice(p):a?.priceText||productPrice(p))} ${hasPrice||a?.priceText?` <span>· ${hasPrice?'页面参考价，以商品页为准':'AI 提取，请核对'}</span>`:''}</p><a class="product-source" href="${esc(p.sourceURL)}" target="_blank" rel="noopener noreferrer">${esc(p.sourceHost)} · 查看原商品</a><p class="field-help">${esc(p.method)} · 读取于 ${studioTime(p.fetchedAt)}${p.brand||a?.brand?' · '+esc(p.brand||a.brand):''}</p>${p.displaySizes||a?.sizeText?`<p class="field-help">${p.displaySizes?'页面尺码':'展示尺码'} · ${esc(p.displaySizes||a.sizeText)}${p.displaySizes?'':'（AI 提取）'}</p>`:''}<section id="product-analysis" class="product-analysis">${productAnalysisContent(row)}</section>${image?'':productPhotoForm()}${image?`<div class="product-tryon-entry" id="product-tryon-entry" tabindex="-1"><button class="button primary" type="button" data-product-action="tryon" ${studioReady('tryon')?'':'disabled'}>用照片试穿</button><p class="field-help">${studioReady('tryon')?'选好单件衣物图即可试穿。':'商品试衣需要已配对且通过验证的本机服务。'}</p></div>`:''}${p.warnings.length?`<ul class="product-notes">${p.warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul>`:''}<form id="product-confirm-form"><input type="hidden" name="imageIndex" value="${Number(f.imageIndex)}"><label for="product-name">衣物名称</label><input class="input" id="product-name" name="name" maxlength="40" value="${esc(f.name)}" required><div class="form-columns"><div><label for="product-category">分类（请核对）</label><select class="input" id="product-category" name="category">${options(['上装','下装','外套','鞋履','套装'],f.category)}</select></div><div><label for="product-color">颜色</label><input class="input" id="product-color" name="color" maxlength="15" value="${esc(f.color)}" placeholder="按选中的商品图填写" required></div></div><div class="form-columns"><div><label for="product-warmth">厚薄（按实物确认）</label><select class="input" id="product-warmth" name="warmth">${Object.entries(warmthNames).map(([v,l])=>`<option value="${v}" ${v===String(f.warmth)?'selected':''}>${l}</option>`).join('')}</select></div><div><label for="product-style">风格</label><select class="input" id="product-style" name="style">${options(['百搭','简约自然','活力休闲','经典质感'],f.style)}</select></div></div><label class="product-ownership" for="product-owned"><input type="checkbox" id="product-owned" name="owned" ${f.owned?'checked':''}><span>我已拥有这件衣物，保存后允许参与天气搭配</span></label><p class="field-help">未勾选会保存为“待购”，不会混入实际衣橱推荐。商品页不能确定真实厚薄、尺码或合身程度，请核对填写。请仅保存有权使用的商品图片。</p><button class="button secondary block" type="submit" ${market.busy||!image?'disabled':''}>${market.busy?'正在保存到云端…':f.owned?'确认加入我的衣橱':'保存为待购衣物'}</button></form>${purchasePanel()}</div></section>`}
importPage=function(){const draft=productDraft();return `${heading('发现好衣，先看看上身效果。','粘贴商品链接，选一张商品图试穿，也可以保存到衣橱。')}<section class="panel product-link-panel"><form id="product-link-form"><label for="product-link">商品链接或含链接的分享文字</label><div class="product-link-input"><input class="input" id="product-link" name="url" type="text" inputmode="url" maxlength="4096" autocomplete="off" placeholder="粘贴 https:// 开头的商品详情链接" value="${esc(market.url)}" required><button class="button primary" type="submit" ${market.busy?'disabled':''}>${icon('link')}${market.busy?'正在读取…':'读取商品信息'}</button></div></form><p class="field-help">可尝试淘宝／天猫、京东、拼多多及部分服装品牌官网的公开页面。读取不到时，可以上传商品展示页的截图。</p><div class="product-feedback" role="status" aria-live="polite">${market.busy?'正在处理，请保持页面打开…':market.error?`<p class="error">${esc(market.error)}</p><button type="button" class="text-button" data-product-action="manual">改用商品页截图</button>`:''}</div></section>${draft?productPreview(draft):`<div class="product-intro"><div>${icon('hanger')}<h2>先确认，再保存。</h2><p>名称和图片来自商品页面，分类、颜色与厚薄由你核对。<br>已经拥有的衣物可参与天气搭配，喜欢但还没买的先标为待购。</p></div><button class="button secondary" data-product-action="manual">上传商品页截图或商品图</button></div>`}<details id="product-manual-details" class="panel product-manual" ${market.manualOpen||market.error?'open':''}><summary>上传商品页截图或商品图</summary><form id="product-manual-form"><p>在购物 App 或浏览器打开商品，截取含主图、商品名称和价格的区域。请先裁去账号、地址或订单信息。</p><label for="product-manual-link">原商品链接</label><input class="input" id="product-manual-link" name="url" type="text" inputmode="url" autocomplete="off" maxlength="4096" value="${esc(market.url)}" placeholder="https://…" required><label for="product-manual-title">商品名称（可选）</label><input class="input" id="product-manual-title" name="title" maxlength="180" value="${esc(market.manualTitle)}" placeholder="例如：日常牛仔外套"><div class="product-capture-inputs"><div><label for="product-manual-capture">商品展示页截图</label><input class="input" id="product-manual-capture" type="file" accept="image/jpeg,image/png,image/webp">${market.captureFile?`<p class="field-help">${esc(market.captureFile.name)}</p>`:''}</div><div><label for="product-manual-image">单件商品图</label><input class="input" id="product-manual-image" type="file" accept="image/jpeg,image/png,image/webp"></div></div><label for="product-manual-text">复制的商品文字（可选）</label><textarea class="input" id="product-manual-text" name="text" maxlength="1600" rows="3" placeholder="可粘贴标题、显示价格或尺码">${esc(market.manualText)}</textarea>${market.manualURL?`<img class="product-manual-preview" src="${market.manualURL}" alt="手动上传的商品图预览"><p class="field-help">已选择：${esc(market.manualFile.name)}</p>`:''}<p class="field-help">至少上传一张图。截图用于提取文字，试衣和保存需要单件商品图，可稍后补充。</p><button type="submit" class="button secondary" ${market.busy?'disabled':''}>上传并预览</button></form></details><section class="product-history"><div class="section-title"><h2>最近导入</h2><button class="text-button" data-product-action="refresh" ${market.busy?'disabled':''}>重新从云端读取</button></div>${market.imports.length?`<div class="product-history-list">${market.imports.map(row=>`<article><div><h3>${esc(row.product.recognized?.title||row.product.title)}</h3><p>${esc(row.product.sourceHost)} · ${row.status==='draft'?'待确认':row.status==='saved'?row.garmentId?'已保存到衣橱':'关联衣物已删除':'处理中'} · ${studioTime(row.createdAt)}</p></div><div class="product-history-actions">${row.status==='draft'?`<button class="text-button" data-product-select="${row.id}" ${market.busy?'disabled':''}>继续确认</button>`:''}${row.status==='saved'&&row.garmentId?`<button class="text-button" data-product-view="${row.garmentId}">查看衣物</button>`:''}<button class="text-button danger" data-product-delete="${row.id}" ${market.busy?'disabled':''}>删除记录</button></div></article>`).join('')}</div>`:'<p class="product-history-empty">导入后会保留来源与确认进度，换设备登录同一账号可继续。</p>'}<p class="field-help">待确认预览保留 24 小时，过期后会在再次访问时清理。删除导入记录不会删除已保存的衣物。</p></section>`};
function productAnalysisJob(row){
  const index=row.capture?.index??Number(market.fields.imageIndex);
  return studio.jobs.filter(j=>j.productAnalysis?.importId===row.id&&j.productAnalysis.imageIndex===index)
    .sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
}

function productAnalysisContent(row){
  if(!row.capture&&!row.images.length)return '';
  const job=productAnalysisJob(row),result=job?.result,info=result?.productInfo;
  const busy=job&&['queued','processing'].includes(job.status);
  const local=studio.capability?.provider==='local';
  const cloud=studio.capability?.openaiAvailable||(!local&&studioReady('analyze'));
  const ready=local&&studioReady('analyze');
  const note=local?studio.capability.message:'视觉识别服务暂时不可用。';
  const queued=job?.provider==='local'&&!studio.capability?.online?'已排队。'+note:'已排队，等待模型处理。';
  const status=busy?(job.status==='queued'?queued:job.stage||'正在分析商品图和展示文字…'):job?.error||'';
  const suggestions=info?[info.title,info.brand,info.priceText,info.sizeText].filter(Boolean):[];
  return '<h3>识别商品与分类</h3>'+
    (status?'<p class="'+(job.status==='failed'?'error':'field-help')+'" role="status">'+esc(status)+'</p>':'')+
    (info?'<p class="product-analysis-suggestion">'+esc(result.category)+' · '+esc(result.name)+' · '+esc(result.color)+'</p>'+
      (suggestions.length?'<p class="field-help">提取的展示文字，请核对：'+suggestions.map(esc).join(' · ')+'</p>':'')+
      '<button type="button" class="button secondary" data-product-action="adopt" data-job-id="'+job.id+'">采用识别结果</button>':'')+
    (busy?'<button type="button" class="button secondary" data-product-action="cancel-analysis" data-job-id="'+job.id+'">取消识别</button>':
      !info&&(ready||cloud)?'<form id="product-analysis-form">'+
        (ready&&cloud?'<label for="product-analysis-provider">处理方式</label><select class="input" id="product-analysis-provider" name="provider">'+options(['本机视觉模型','OpenAI（按用量计费）'],'本机视觉模型')+'</select>':
          '<input type="hidden" name="provider" value="'+(ready?'本机视觉模型':'OpenAI（按用量计费）')+'">')+
        '<p class="field-help">'+esc(ready?'默认使用已配对电脑。'+(!studio.capability.online?'电脑恢复在线后开始识别。':''):'将使用 OpenAI 视觉模型，按用量计费。')+'</p>'+
        '<label class="product-ownership" for="product-analysis-consent"><input id="product-analysis-consent" type="checkbox" required><span>同意将这张'+(row.capture?'截图':'商品图')+'和所填商品文字发送给所选模型。请先裁去账号、订单等个人信息。</span></label>'+
        '<button type="submit" class="button primary">'+(job?'重新识别':'识别商品信息')+'</button></form>':
    !info?'<p class="field-help">'+esc(note)+' 你仍可以填写和保存商品信息。</p>':'');
}
function productAnalysisRefresh(){
  const row=productDraft(),panel=$('#product-analysis');
  if(route!=='import'||!row||!panel)return;
  const html=productAnalysisContent(row);
  if(panel.productContent===html)return;
  const consent=$('#product-analysis-consent')?.checked,provider=$('#product-analysis-provider')?.value;
  panel.innerHTML=html;
  panel.productContent=html;
  if(consent&&$('#product-analysis-consent'))$('#product-analysis-consent').checked=true;
  if(provider&&$('#product-analysis-provider'))$('#product-analysis-provider').value=provider;
}

function productPhotoForm(){
  return '<form id="product-photo-form"><label for="product-photo-file">用于保存和试衣的单件商品图</label>'+
    '<p class="field-help">可在原商品页另存主图，或用手机相册从截图裁出衣服。</p>'+
    '<input class="input" id="product-photo-file" name="image" type="file" accept="image/jpeg,image/png,image/webp" required>'+
    '<button class="button secondary" type="submit">补充商品图</button></form>';
}

async function productAnalyze(form){
  const row=productDraft();
  if(!row||market.busy||!form.reportValidity())return;
  const fields=new FormData(form),provider=fields.get('provider')==='本机视觉模型'?'local':'openai';
  const submit=form.querySelector('button');
  submit.disabled=true;
  try{
    const job=await studioCreate('analyze',{consent:$('#product-analysis-consent').checked,provider,productAnalysis:{
      importId:row.id,imageIndex:row.capture?.index??Number(market.fields.imageIndex)
    }});
    productAnalysisRefresh();
    if(job.provider==='openai')await studioRun(job);
  }finally{submit.disabled=false;productAnalysisRefresh()}
}
const productBaseDetail=detail;
detail=function(id){productBaseDetail(id);const garment=item(id);if(garment?.status==='待购')$('#dialog-content .dialog-body').insertAdjacentHTML('beforeend',purchasePanel(garment));const source=garment?.source,url=productSourceURL(source?.url);if(!source||!url)return;const hasPrice=source.price!=null||source.priceRange;$('#dialog-content .dialog-body').insertAdjacentHTML('beforeend',`<section class="product-detail-source"><h3>商品来源</h3><p>${esc(source.title||'')}</p><p>${esc(hasPrice?productPrice(source):source.displayPrice||productPrice(source))}${hasPrice?' · 页面参考价':source.displayPrice?' · AI 提取，请核对':''}</p>${source.brand||source.displaySizes?`<p>${[source.brand,source.displaySizes].filter(Boolean).map(esc).join(' · ')}</p>`:''}<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">查看原商品页面</a><p class="field-help">导入读取于 ${studioTime(source.fetchedAt)} · ${esc(source.method||'商品链接导入')}</p></section>`)};
const productBaseWardrobe=wardrobe;
wardrobe=function(){return productBaseWardrobe().replace('<label class="search">',`<label class="product-status-filter" for="wardrobe-status">衣物状态<select class="input" id="wardrobe-status">${options(['全部状态','可穿','待洗','收纳','待购'],state.wardrobeStatus||'全部状态')}</select></label><label class="search">`)};
document.addEventListener('input',event=>{const el=event.target;if(el.id==='product-link')market.url=el.value;if(el.id==='product-manual-link')market.url=el.value;if(el.id==='product-manual-title')market.manualTitle=el.value;if(el.id==='product-manual-text')market.manualText=el.value;if(el.closest('#product-confirm-form'))market.fields=productDraftFields($('#product-confirm-form'))});
document.addEventListener('paste',event=>{
  const input=event.target;
  if(input.id!=='product-link'&&input.id!=='product-manual-link')return;
  const pasted=event.clipboardData?.getData('text/plain');
  if(!pasted||!/[\r\n]/.test(pasted))return;
  const {selectionStart,selectionEnd,value,maxLength}=input;
  const available=maxLength-value.length+selectionEnd-selectionStart;
  event.preventDefault();
  input.setRangeText(pasted.replace(/[\r\n]+/g,' ').slice(0,Math.max(0,available)),selectionStart,selectionEnd,'end');
  market.url=input.value;
});
document.addEventListener('change',event=>{const el=event.target;if(el.name==='productPreviewImage'){market.fields.imageIndex=Number(el.value);const image=productDraft()?.images.find(i=>i.index===Number(el.value)),preview=$('.product-main-image'),hidden=$('#product-confirm-form [name="imageIndex"]');if(image&&preview)preview.src=image.url;if(hidden)hidden.value=el.value;productAnalysisRefresh()}if(el.id==='product-owned'){const form=$('#product-confirm-form');market.fields=productDraftFields(form);const save=form.querySelector('[type="submit"]');if(save)save.textContent=market.fields.owned?'确认加入我的衣橱':'保存为待购衣物'}if(el.id==='wardrobe-status'){state.wardrobeStatus=el.value;render()}if(el.id==='product-manual-capture'&&el.files[0])action(async()=>{market.captureFile=await studioPreparePhoto(el.files[0]);market.manualOpen=true;productRender()});if(el.id==='product-manual-image'&&el.files[0])action(async()=>{const file=await studioPreparePhoto(el.files[0]);if(market.manualURL)URL.revokeObjectURL(market.manualURL);market.manualFile=file;market.manualURL=URL.createObjectURL(file);market.manualOpen=true;productRender()})});
document.addEventListener('submit',event=>{const form=event.target;
  if(form.id==='product-analysis-form'){event.preventDefault();action(()=>productAnalyze(form));return}
  if(form.id==='product-photo-form'){
    event.preventDefault();
    action(async()=>{
      const row=productDraft(),submit=form.querySelector('button');
      submit.disabled=true;
      try{
        const photo=await studioPreparePhoto(form.elements.image.files[0]),body=new FormData();
        body.set('image',photo,photo.name);
        const result=await api('/api/imports/'+row.id+'/photo',{method:'POST',body});
        await loadMarket();
        if(market.activeId===row.id)market.fields.imageIndex=result.import.images[0].index;
        productRender();
        toast('已补充单件商品图。');
      }finally{submit.disabled=false}
    });
    return;
  }
  if(!['product-link-form','product-manual-form','product-confirm-form'].includes(form.id))return;event.preventDefault();if(market.busy)return;action(async()=>{
  let options={method:'POST'},endpoint='/api/imports',isCommit=form.id==='product-confirm-form';
  if(isCommit){const draft=productDraft();if(!draft)throw new Error('请先读取商品并确认图片。');market.fields=productDraftFields(form);endpoint=`/api/imports/${draft.id}/commit`;options.body=JSON.stringify(market.fields)}
  else if(form.id==='product-manual-form'){
    if(!market.manualFile&&!market.captureFile)throw new Error('请上传商品展示页截图或单件商品图。');
    market.url=form.elements.url.value.trim();
    const body=new FormData();
    body.set('url',market.url);
    body.set('title',market.manualTitle.trim());
    body.set('text',market.manualText.trim());
    if(market.manualFile)body.set('image',market.manualFile,market.manualFile.name);
    if(market.captureFile)body.set('capture',market.captureFile,market.captureFile.name);
    options.body=body;
  }
  else{market.url=form.elements.url.value.trim();options.body=JSON.stringify({url:market.url});market.activeId=''}
  let imported=false;
  market.busy=true;market.error='';productRender();try{const result=await api(endpoint,options);await loadMarket();if(isCommit){await loadCloud();state.wardrobeStatus='全部状态';category='全部';search='';navigate('wardrobe');await refreshRecommendations();toast(result.garment.status==='待购'?'已保存为待购。购买后可在详情中设为可穿。':'商品已保存到你的云端衣橱。')}else{productSelect(result.import);imported=true;market.url=result.import.product.sourceURL;market.manualOpen=false;market.manualFile=null;market.captureFile=null;market.manualText='';market.manualTitle='';if(market.manualURL)URL.revokeObjectURL(market.manualURL);market.manualURL='';toast(result.import.capture?'截图已上传，可以识别商品。':result.import.images.length?'商品已准备好，请核对信息。':'已读取页面信息，请补充单件商品图。')}}catch(error){market.error=error.message;market.manualOpen=true;try{await loadMarket()}catch{}throw error}finally{
    market.busy=false;
    productRender();
    if(imported&&route==='import'){
      const next=$('#product-analysis form button')||$('#product-tryon-entry')||$('#product-photo-file');
      next?.focus({preventScroll:true});
      next?.scrollIntoView({block:'center',behavior:'instant'});
    }
  }
})});
document.addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;const d=button.dataset;if(!d.productAction&&!d.productSelect&&!d.productDelete&&!d.productView)return;action(async()=>{
  if(d.productSelect){const row=market.imports.find(i=>i.id===d.productSelect);if(row){productSelect(row);market.error='';productRender();document.querySelector('.product-preview')?.scrollIntoView({block:'start',behavior:'smooth'})}return}
  if(d.productView){detail(d.productView);return}
  if(d.productDelete){openDialog(`${dialogHead('删除这条导入记录？')}<p>会清理临时商品图片与预览记录，已保存到衣橱的衣物及其图片会保留。</p><button class="button secondary danger" data-product-action="confirm-delete" data-import-id="${d.productDelete}">确认删除导入记录</button>`);return}
  if(d.productAction==='confirm-delete'){button.disabled=true;try{await api(`/api/imports/${d.importId}`,{method:'DELETE'});$('#dialog').close();await loadMarket();productRender();toast('导入记录已删除。')}finally{button.disabled=false}return}
  if(d.productAction==='tryon'){
    const row=productDraft(),form=$('#product-confirm-form');
    if(!row||!form)return;
    const fields=productDraftFields(form);
    productTryonDialog(row,fields.imageIndex,fields.category);
    return;
  }
  if(d.productAction==='adopt'||d.productAction==='cancel-analysis'){
    const row=productDraft();
    if(!row)return;
    button.disabled=true;
    try{
      if(d.productAction==='cancel-analysis'){
        const {job}=await api('/api/ai/jobs/'+d.jobId+'/cancel',{method:'POST'});
        studio.jobs=studio.jobs.map(j=>j.id===job.id?job:j);
        productAnalysisRefresh();
      }else{
        const {import:updated}=await api('/api/imports/'+row.id+'/apply-analysis',{method:'POST',body:JSON.stringify({jobId:d.jobId})});
        const {name,category,color,style}=updated.product.recognized;
        market.imports=market.imports.map(i=>i.id===updated.id?updated:i);
        if(market.activeId===updated.id)Object.assign(market.fields,{name,category,color,style});
        productRender();
        $('#product-name')?.focus({preventScroll:true});
        toast('已填入建议分类与衣物信息，请核对。');
      }
    }finally{button.disabled=false}
    return;
  }
  if(d.productAction==='refresh'){await loadMarket();productRender();return}
  if(d.productAction==='manual'){market.manualOpen=true;productRender();$('#product-manual-details')?.scrollIntoView({block:'start',behavior:'smooth'})}
})});
const productBaseLoadCloud=loadCloud;
loadCloud=async function(){await productBaseLoadCloud();try{await loadMarket()}catch(error){market.error='商品导入记录暂时无法读取：'+error.message}};
