'use strict';
const modeling={jobs:[],agent:null,error:'',kind:'garment',garmentId:'',title:'',height:'',quality:'preview',consent:false,file:null,photoURL:'',busy:false,activeId:/^#modeling\/([a-f0-9-]{36})$/.exec(location.hash)?.[1]||'',viewerKey:'',refreshing:false};
const modelStatuses={queued:'等待本机',running:'本机处理中',succeeded:'已生成',failed:'生成失败',cancelled:'已取消',deleting:'正在删除'};
const modelTextureModes={projection:'正面投影',single360:'单图 360°',multi360:'多图 360°'};
const modelSides={left:'左侧（从正面看）',right:'右侧（从正面看）',back:'背面'};
modeling.textureMode='projection';
modeling.viewPhotos={};
modeling.preparing=0;
function modelingTabs(){return `<nav class="modeling-tabs" aria-label="试衣与建模"><a href="#fitting" ${route==='fitting'?'aria-current="page"':''}>照片试衣</a><a href="#modeling" ${route==='modeling'?'aria-current="page"':''}>三维建模</a><a href="#fit" ${route==='fit'?'aria-current="page"':''}>三维穿衣</a></nav>`}
const modelingBaseFitting=fitting;
fitting=function(){return modelingTabs()+modelingBaseFitting()};
function modelingOnline(){return modeling.agent?.online&&modeling.agent?.ready&&!modeling.agent?.paused}
function modelingAgentText(){const a=modeling.agent;return !a?'尚未连接本机服务':!a.online?'本机服务离线':!a.ready?'本机引擎尚未就绪':a.paused?'已暂停领取新任务':'本机 GPU 已连接'}
function modelingQueueText(){
  const a=modeling.agent;
  if(!a)return '先在本机配对并启动建模服务；已提交的任务会等待配对。';
  if(a.paused)return '已暂停领取。恢复后，本机会继续处理等待中的任务。';
  if(!a.online)return '等待电脑上线。请启动电脑上的本机建模服务。';
  if(!a.ready)return '本机引擎未就绪，请在电脑上检查模型与运行环境。';
  if(modeling.textureMode!=='projection'&&!a.texture360)return '任务可先排队，等待启用 360° 建模的 GPU 服务。';
  return '本机服务已连接，按提交顺序逐个处理。';
}
function modelingStage(job){
  if(job?.status==='queued'&&job.options?.textureMode&&!modeling.agent?.texture360)return '等待启用 360° 建模的 GPU 服务';
  if(job?.status==='queued')return modelingOnline()?'已排队，等待本机领取':modelingAgentText();
  return job?.stage||'等待本机开始处理';
}
function stableModelRequest(flow,payload,photo,views=[]){
  const fields=JSON.stringify(payload);
  const previous=flow.lastRequest;
  if(previous?.fields!==fields||previous.photo!==photo||previous.views?.length!==views.length||views.some((file,index)=>file!==previous.views[index])){
    flow.lastRequest={fields,photo,views,key:crypto.randomUUID()};
  }
  return flow.lastRequest.key;
}
function modelingSource(){return modeling.kind==='garment'?item(modeling.garmentId):null}
function modelingResetConsent(){modeling.consent=false;const consent=$('#model-consent');if(consent)consent.checked=false;const cloud=$('#model-openai');if(cloud)cloud.checked=false}
function modelingResetPhoto(){if(modeling.photoURL)URL.revokeObjectURL(modeling.photoURL);modeling.file=null;modeling.photoURL='';modeling.viewPhotos={};modelingResetConsent()}
function modelingViewFields(){
  if(modeling.textureMode!=='multi360')return '';
  return `<fieldset class="modeling-views"><legend>补充拍摄角度</legend>
    <p class="field-help">至少添加一张。建议拍齐左右侧和背面，保持姿势、距离与光线一致，让主体完整入镜。每张照片会压缩至 2MB 内。</p>
    ${Object.entries(modelSides).map(([view,label])=>`<div class="modeling-view-upload" data-view-slot="${view}">
      <label for="model-photo-${view}">${label}</label>
      <input class="input" id="model-photo-${view}" data-model-view="${view}" type="file" accept="image/jpeg,image/png,image/webp">
      <div class="modeling-view-file"><small aria-live="polite">${esc(modeling.viewPhotos[view]?.name||'')}</small>
        <button class="text-button" type="button" data-model-remove-view="${view}" aria-label="移除${label}照片" ${modeling.viewPhotos[view]?'':'hidden'}>移除</button></div>
    </div>`).join('')}</fieldset>`;
}
function modelingModeFields(){
  return `<label for="model-texture-mode">建模档位</label><select class="input" id="model-texture-mode">${Object.entries(modelTextureModes).map(([mode,label])=>`<option value="${mode}" ${modeling.textureMode===mode?'selected':''}>${label}</option>`).join('')}</select>
    <p id="model-mode-help" class="field-help">${modelingModeHelp()}</p>`;
}
function modelingModeHelp(){
  if(modeling.textureMode==='single360')return '上传一张正面照，侧背纹理由 AI 推断。';
  if(modeling.textureMode==='multi360')return '以正面照生成几何，侧面与背面照片用于贴图，其余区域由 AI 补全。';
  return '适合快速查看轮廓，侧背面使用中性色。';
}
function modelingCoverageReport(job){
  const report=job.report?.textureCoverage;
  if(job.options?.textureMode!=='multi360'||report?.metric!=='mesh-surface-area'||![report.real,report.ai].every(Number.isFinite))return '';
  const format=value=>value.toLocaleString('zh-CN',{maximumFractionDigits:2})+'%';
  return `<dl class="modeling-coverage"><div><dt>实拍覆盖率</dt><dd>${format(report.real)}</dd></div>
    <div><dt>AI 补全比例</dt><dd>${format(report.ai)}</dd></div></dl>
    <p class="field-help">根据最终模型的表面积计算。角度不匹配或被遮挡的面会使用 AI 纹理。${report.real===0?'本次无可用实拍投影区域，可按拍摄提示重拍。':''}</p>`;
}
function modelingFields(){const g=modelingSource();return `${modeling.kind==='garment'?`<label for="model-source">衣物照片来源</label><select class="input" id="model-source"><option value="">上传正面照片</option>${state.garments.map(g=>`<option value="${g.id}" ${g.id===modeling.garmentId?'selected':''}>${esc(g.name)} · ${esc(g.status)}</option>`).join('')}</select>`:'<p class="field-help">请上传你有权使用的单人全身照片，双脚和头部完整入镜，避免遮挡。</p>'}${g?`<div class="modeling-source-preview">${img(g.originalImage||g.image,g.name)}<p>使用「${esc(g.name)}」的原始照片<br><span>模型会关联这件衣物。</span></p></div>`:`<label class="modeling-photo" for="model-photo">${modeling.photoURL?`<img src="${modeling.photoURL}" alt="本次建模照片预览">`:icon('camera')}<span>${modeling.file?esc(modeling.file.name):modeling.kind==='avatar'?'选择本人正面全身照片':'选择衣物正面照片'}</span><input id="model-photo" type="file" accept="image/jpeg,image/png,image/webp"></label><p class="field-help">JPG、PNG、WebP；手机大图会在本机缩小至 2MB 内。衣物尽量平铺或悬挂，完整入镜。</p>`}<label for="model-title">模型名称</label><input class="input" id="model-title" name="title" maxlength="60" value="${esc(modeling.title)}" placeholder="${modeling.kind==='avatar'?'例如：我的日常形象':'例如：蓝色上衣模型'}" required>${modeling.kind==='avatar'?`<label for="model-height">身高（厘米，可选）</label><input class="input" id="model-height" type="number" min="100" max="230" step="1" inputmode="numeric" value="${esc(modeling.height)}" placeholder="只用于整体缩放模型"><p class="field-help">照片不能测量真实身形；填写身高会调整模型整体高度。</p><button type="button" class="text-button" data-fit-open-body>录入自定义身材尺寸</button>`:''}`}
function modelingJobList(){return modeling.jobs.length?modeling.jobs.map(j=>`<button class="modeling-job ${j.id===modeling.activeId?'selected':''}" data-model-select="${j.id}" aria-pressed="${j.id===modeling.activeId}"><span><strong>${esc(j.title)}</strong><small>${j.kind==='avatar'?'人物':'衣物'} · ${studioTime(j.createdAt)}</small></span><span class="modeling-state ${j.status==='failed'?'error':''}">${modelStatuses[j.status]||'状态未知'}</span></button>`).join(''):'<p class="modeling-empty-list">还没有模型。选择照片开始建模，结果会随账号保存。</p>'}
function modelingViewer(job){if(!job)return `<div class="modeling-empty-view">${icon('hanger')}<h3>转个角度，看自己的衣物。</h3><p>生成后可在这里旋转、缩放和下载三维模型。<br>未生成前不会显示替代模型。</p></div>`;return `<div class="modeling-view-heading"><div><h3>${esc(job.title)}</h3><p>${job.kind==='avatar'?'人物照片重建':'衣物照片重建'} · ${modelTextureModes[job.options?.textureMode||'projection']||'正面投影'} · ${modelStatuses[job.status]||'状态未知'}</p></div><button class="text-button danger" ${['queued','running'].includes(job.status)?'data-model-cancel':'data-model-delete'}="${job.id}">${['queued','running'].includes(job.status)?'取消任务':job.status==='succeeded'?'删除模型':'删除记录'}</button></div>${job.options?.assistance?`<p class="field-help">${job.options.assistance.status==='succeeded'?'GPT‑6.2 Sol 照片检查':'OpenAI 照片检查未完成，已继续本机建模'}${job.options.assistance.notes?' · '+esc(job.options.assistance.notes):''}</p>`:''}${job.status==='succeeded'&&job.model?`${modelPreviewMarkup(job,job.title+'的三维模型')}<p class="field-help">${esc(job.report?.engine||'本地 GPU')} · ${job.report?.triangles?.toLocaleString('zh-CN')||'—'} 个三角面 · ${esc(job.report?.colorMethod||'单视图重建')}</p>${modelingCoverageReport(job)}<p class="field-help">${job.options?.textureMode?'几何来自正面照片，遮挡部位和补全纹理可能与实物不同。':'正面照片投影，侧背面使用中性色。'}模型用于外观预览。</p>`:`<div class="modeling-progress-view">${job.input?`<img src="${esc(job.input)}" alt="${esc(job.title)}的建模原照">`:icon('camera')}<h3 data-model-stage>${esc(modelingStage(job))}</h3><p data-model-error class="${job.error?'error':''}">${esc(job.error||(job.status==='cancelled'?'任务原照已清理。':'电脑需开机并运行本地建模服务。任务提交后可以关闭网页，稍后回来查看。'))}</p>${job.status==='failed'&&job.input?`<button class="button secondary" data-model-retry="${job.id}" >用原照片重试</button>`:''}</div>`}`}
function modelingPage(){modeling.viewerKey='';return `${modelingTabs()}${heading('把照片，变成可以转动的模型。','衣物与人物分别重建，在自己的电脑上处理，生成结果保存在当前账号。',modeling.jobs.length?'<a class="button secondary" href="#my-models" data-model-jump>查看已保存模型</a>':'')}<section class="modeling-agent" aria-label="本机建模服务状态"><div>${icon('camera')}<span><strong id="model-agent-status">${modelingAgentText()}</strong><small id="model-agent-device">${esc(modeling.agent?.deviceName||'等待本机服务连接')}</small></span></div><button class="button secondary" id="model-agent-pause" data-model-action="pause" ${!modeling.agent?.online?'disabled':''}>${modeling.agent?.paused?'恢复任务领取':'暂停新任务'}</button></section><p id="modeling-error" class="error" role="status">${esc(modeling.error)}</p><div class="modeling-layout"><section class="panel modeling-create"><h2>新建三维模型</h2><form id="modeling-form"><fieldset class="modeling-kind"><legend>建模对象</legend><label><input type="radio" name="modelKind" value="garment" ${modeling.kind==='garment'?'checked':''}>衣物模型</label><label><input type="radio" name="modelKind" value="avatar" ${modeling.kind==='avatar'?'checked':''}>我的形象</label></fieldset>${modelingModeFields()}<div id="modeling-fields">${modelingFields()}</div><div id="modeling-view-fields">${modelingViewFields()}</div><div id="model-geometry-controls" ${modeling.textureMode==='projection'?'':'hidden'}><label for="model-quality">几何质量</label><select id="model-quality" class="input"><option value="preview" ${modeling.quality==='preview'?'selected':''}>预览 · 256 分辨率</option><option value="detail" ${modeling.quality==='detail'?'selected':''}>细节 · 384 分辨率，耗时更长</option></select></div><label class="ai-consent" for="model-consent"><input id="model-consent" type="checkbox" ${modeling.consent?'checked':''} required><span>我有权使用本次照片，同意临时保存到当前账号，交由已配对的本机 GPU 处理，并保存生成模型。</span></label><div id="model-openai-controls" ${modeling.textureMode==='projection'?'':'hidden'}>${modeling.openaiAvailable?'<label class="ai-consent" for="model-openai"><input id="model-openai" type="checkbox"><span>允许 GPT‑6.2 Sol 检查本次照片并选择几何质量。同意发送照片给 OpenAI，API 按用量计费。</span></label>':''}</div><button class="button primary block" id="model-submit" type="submit" ${modeling.busy?'disabled':''}>${modeling.busy?'正在上传照片…':'提交本机建模'}</button><p class="field-help">成功后清理本次任务原照；失败或等待中的原照最多保留 24 小时，并在再次访问时清理。衣橱原图会保留。每次最多 5 个待处理任务。</p><p id="model-queue-hint" class="field-help">${modelingQueueText()}</p></form></section><section class="modeling-gallery" id="my-models" aria-label="我的三维模型"><div class="section-title"><h2>我的三维模型</h2><button class="text-button" data-model-action="refresh">刷新状态</button></div><div class="modeling-jobs" id="modeling-jobs">${modelingJobList()}</div><div class="panel modeling-view" id="modeling-view">${modelingViewer(modeling.jobs.find(j=>j.id===modeling.activeId))}</div></section></div><p class="modeling-privacy">照片与模型仅当前账号可见。删除衣物会一并删除其关联模型；人物模型可单独删除。人物模型保留照片中的穿着，不会自动换装。<br>Powered by Tencent Hunyuan · 在你的电脑上独立运行。</p>`}
function modelingSetViewer(){
  const job=modeling.jobs.find(j=>j.id===modeling.activeId);
  const key=job?`${job.id}:${job.status}:${job.model||''}:${job.options?.assistance?.status||''}:${job.status==='failed'?job.error:''}`:'empty';
  if(modeling.viewerKey===key){const stage=$('[data-model-stage]');if(stage)stage.textContent=modelingStage(job);return}
  const view=$('#modeling-view');
  if(!view)return;
  modeling.viewerKey=key;
  modelPreviewRelease(view);
  view.innerHTML=modelingViewer(job);
}
function modelingUpdate(){if(route!=='modeling'||state.loading||!state.user||!$('#modeling-form'))return;const status=$('#model-agent-status'),device=$('#model-agent-device'),pause=$('#model-agent-pause');status.textContent=modelingAgentText();device.textContent=modeling.agent?.deviceName||'等待本机服务连接';pause.textContent=modeling.agent?.paused?'恢复任务领取':'暂停新任务';pause.disabled=!modeling.agent?.online;$('#modeling-error').textContent=modeling.error;$('#model-queue-hint').textContent=modelingQueueText();const list=$('#modeling-jobs');if(!list.contains(document.activeElement))list.innerHTML=modelingJobList();modelingSetViewer()}
async function loadModeling(){const [status,list]=await Promise.all([api('/api/modeling/status'),api('/api/modeling/jobs')]);modeling.agent=status.agent;modeling.openaiAvailable=status.openaiAvailable;modeling.jobs=list.jobs;if(!modeling.jobs.some(j=>j.id===modeling.activeId))modeling.activeId=modeling.jobs[0]?.id||'';modeling.error=''}
async function modelingRefresh(){if(modeling.refreshing)return;modeling.refreshing=true;try{await loadModeling()}catch(error){modeling.error=error.message}finally{modeling.refreshing=false;modelingUpdate()}}
const modelingBaseLoadCloud=loadCloud;
loadCloud=async function(){await modelingBaseLoadCloud();try{await loadModeling()}catch(error){modeling.error='建模记录暂时无法读取：'+error.message}};
const modelingBaseRender=render;
render=function(){modelingBaseRender();if(route==='modeling'&&state.user&&!state.offline&&!state.loading&&!state.error)modelingSetViewer()};
const modelingBaseDetail=detail;
detail=function(id){modelingBaseDetail(id);if(!item(id))return;$('#dialog-content .dialog-body').insertAdjacentHTML('beforeend',`<section class="modeling-detail"><h3>衣物三维模型</h3><p>用这件衣物的照片在本机估计三维形状，生成后可以旋转查看和下载。</p><button class="button secondary" data-model-garment="${id}">生成这件衣物的三维模型</button></section>`)};
const modelingBasePreferences=preferences;
preferences=function(){modelingBasePreferences();$('#dialog-content .dialog-body').insertAdjacentHTML('beforeend','<button class="button secondary block" data-model-action="avatar">我的三维形象</button>')};
document.addEventListener('input',event=>{const e=event.target;if(e.id==='model-title')modeling.title=e.value;if(e.id==='model-height')modeling.height=e.value});
async function modelingPrepareUpload(input){
  const original=input.files[0];
  if(!original)return;
  const view=input.dataset.modelView;
  modeling.preparing++;
  try{
    const photo=await studioPreparePhoto(original);
    if(!input.isConnected||input.files[0]!==original)return;
    modelingResetConsent();
    if(view){
      modeling.viewPhotos[view]=photo;
      const slot=input.closest('[data-view-slot]');
      slot.querySelector('small').textContent=photo.name;
      slot.querySelector('button').hidden=false;
      return;
    }
    if(modeling.photoURL)URL.revokeObjectURL(modeling.photoURL);
    modeling.file=photo;
    modeling.photoURL=URL.createObjectURL(photo);
    const label=input.closest('.modeling-photo'),existing=label.querySelector('img');
    if(existing)existing.src=modeling.photoURL;
    else label.insertAdjacentHTML('afterbegin',`<img src="${modeling.photoURL}" alt="本次建模正面照">`);
    label.querySelector('span').textContent=photo.name;
    if(!modeling.title){
      modeling.title=modeling.kind==='avatar'?'我的三维形象':'我的衣物模型';
      $('#model-title').value=modeling.title;
    }
  }catch(error){
    if(input.isConnected&&input.files[0]===original)input.value='';
    throw error;
  }finally{modeling.preparing--}
}

document.addEventListener('change',event=>{
  const e=event.target;
  if(e.id==='model-quality')modeling.quality=e.value;
  if(e.id==='model-consent')modeling.consent=e.checked;
  if(e.id==='model-texture-mode'){
    modeling.textureMode=e.value;
    modelingResetConsent();
    $('#model-mode-help').textContent=modelingModeHelp();
    $('#model-geometry-controls').hidden=e.value!=='projection';
    $('#model-openai-controls').hidden=e.value!=='projection';
    $('#modeling-view-fields').innerHTML=modelingViewFields();
    $('#model-queue-hint').textContent=modelingQueueText();
  }
  if(e.name==='modelKind'||e.id==='model-source'){
    modelingResetPhoto();
    if(e.name==='modelKind'){modeling.kind=e.value;modeling.garmentId=''}
    else modeling.garmentId=e.value;
    modeling.title=modelingSource()?.name||'';
    $('#modeling-fields').innerHTML=modelingFields();
    $('#modeling-view-fields').innerHTML=modelingViewFields();
  }
  if(e.id==='model-photo'||Object.hasOwn(modelSides,e.dataset?.modelView))action(()=>modelingPrepareUpload(e));
});
document.addEventListener('submit',event=>{
  if(event.target.id!=='modeling-form')return;
  event.preventDefault();
  if(modeling.busy)return;
  action(async()=>{
    if(modeling.preparing)throw new Error('照片正在准备，请稍后提交。');
    const source=modelingSource(),mode=modeling.textureMode;
    if(!source&&!modeling.file)throw new Error('请先选择衣物或上传正面照片。');
    const views=mode==='multi360'?Object.keys(modelSides).filter(view=>modeling.viewPhotos[view]):[];
    if(mode==='multi360'&&!views.length)throw new Error('请添加至少一张侧面或背面照片。');
    if(!modeling.consent)throw new Error('请先确认照片使用与保存方式。');
    const openai=mode==='projection'&&!!$('#model-openai')?.checked;
    const payload={kind:modeling.kind,title:modeling.title.trim(),height:modeling.kind==='avatar'&&modeling.height?Number(modeling.height):null,
      quality:mode==='projection'?modeling.quality:'detail',textureMode:mode,garmentId:source?.id||null,consent:true,openaiAssist:openai,openaiConsent:openai};
    payload.requestKey=stableModelRequest(modeling,payload,source?null:modeling.file,views.map(view=>modeling.viewPhotos[view]));
    let body=JSON.stringify(payload);
    if(!source||views.length){
      body=new FormData();
      body.set('request',JSON.stringify(payload));
      if(!source)body.set('image',modeling.file,modeling.file.name);
      for(const view of views){const file=modeling.viewPhotos[view];body.set(view,file,file.name)}
    }
    modeling.busy=true;
    const submit=$('#model-submit');
    submit.disabled=true;
    submit.textContent='正在上传照片…';
    try{
      const {job}=await api('/api/modeling/jobs',{method:'POST',body});
      modeling.activeId=job.id;
      modeling.lastRequest=null;
      modeling.jobs=[job,...modeling.jobs.filter(record=>record.id!==job.id)];
      modelingUpdate();
      toast('建模任务已保存。');
      $('#modeling-view')?.scrollIntoView({block:'center',behavior:'smooth'});
    }catch(error){modeling.error=error.message;modelingUpdate();throw error}
    finally{modeling.busy=false;if(submit.isConnected){submit.disabled=false;submit.textContent='提交本机建模'}}
  });
});
document.addEventListener('click',event=>{const jump=event.target.closest('[data-model-jump]');if(jump&&jump.dataset.modelJump!==undefined){event.preventDefault();$('#my-models')?.scrollIntoView({block:'start',behavior:'smooth'});return}const b=event.target.closest('button');if(!b)return;const d=b.dataset;
 if(Object.hasOwn(modelSides,d.modelRemoveView)){
   delete modeling.viewPhotos[d.modelRemoveView];
   const slot=b.closest('[data-view-slot]'),input=slot.querySelector('input');
   input.value='';slot.querySelector('small').textContent='';b.hidden=true;input.focus();modelingResetConsent();return;
 }
 if(!d.modelAction&&!d.modelSelect&&!d.modelDelete&&!d.modelRetry&&!d.modelGarment&&!d.modelCancel)return;action(async()=>{
 if(d.modelGarment){if(modeling.kind!=='garment')modelingResetPhoto();modeling.consent=false;modeling.kind='garment';modeling.garmentId=d.modelGarment;modeling.title=item(d.modelGarment)?.name||'';$('#dialog').close();navigate('modeling');return}
 if(d.modelSelect){modeling.activeId=d.modelSelect;modelingUpdate();document.querySelectorAll('[data-model-select]').forEach(el=>{el.classList.toggle('selected',el.dataset.modelSelect===modeling.activeId);el.setAttribute('aria-pressed',String(el.dataset.modelSelect===modeling.activeId))});return}
 if(d.modelDelete){openDialog(`${dialogHead('删除这项建模记录？')}<p>会取消本次任务，删除生成的模型及任务原照。衣橱中的原衣物和照片会保留。</p><button class="button secondary danger" data-model-action="confirm-delete" data-model-id="${d.modelDelete}">确认删除任务与模型</button>`);return}
 if(d.modelAction==='confirm-delete'){b.disabled=true;try{await api(`/api/modeling/jobs/${d.modelId}`,{method:'DELETE'});$('#dialog').close();await modelingRefresh();toast('建模任务与文件已删除。')}finally{b.disabled=false}return}
 if(d.modelCancel){b.disabled=true;try{const {job}=await api(`/api/modeling/jobs/${d.modelCancel}/cancel`,{method:'POST'});await modelingRefresh();toast(job.status==='cancelled'?'建模任务已取消。':'建模任务已经结束。')}finally{b.disabled=false}return}
 if(d.modelRetry){b.disabled=true;try{await api(`/api/modeling/jobs/${d.modelRetry}/retry`,{method:'POST'});await modelingRefresh()}finally{b.disabled=false}return}
 if(d.modelAction==='avatar'){if(modeling.kind!=='avatar')modelingResetPhoto();modeling.kind='avatar';modeling.title='我的三维形象';modeling.garmentId='';$('#dialog').close();navigate('modeling');return}
 if(d.modelAction==='refresh'){await modelingRefresh();return}
 if(d.modelAction==='pause'){b.disabled=true;try{await api('/api/modeling/agent-control',{method:'POST',body:JSON.stringify({paused:!modeling.agent?.paused})});await modelingRefresh()}finally{b.disabled=!modeling.agent?.online}}
})});
setInterval(()=>{if(state.user&&!state.offline&&route==='modeling'&&document.visibilityState==='visible')modelingRefresh()},8000);
