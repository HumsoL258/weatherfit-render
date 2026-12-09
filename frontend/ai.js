'use strict';
const studio={capability:null,preferences:{height:null,fit:'不限定',proportions:'不填写',goals:['显高','平衡比例'],favoriteColors:'',avoidColors:'',notes:''},jobs:[],feedback:[],tasksExpanded:{},adviceJobId:null,running:new Set(),selected:[],photo:null,photoURL:'',prompt:'',error:'',loaded:false,uploadJob:null};
const jobNames={analyze:'识别衣物',cutout:'衣物抠图',tryon:'照片试衣',advice:'个性化搭配'};
const jobStatus={queued:'等待开始',processing:'AI 正在处理',succeeded:'已完成',failed:'未完成',cancelled:'已取消'};
function studioReady(kind){return studio.capability?.configured===true&&(!kind||studio.capability.provider!=='local'||studio.capability.availableKinds?.includes(kind))}
function studioLimit(){return studio.capability?.maxTryonGarments||4}
function studioProvider(){return studio.capability?.provider==='local'?'已配对电脑的本机 AI':'OpenAI'}
function studioNotice(){if(!studio.capability)return notice('正在检查 AI 服务连接…');if(studio.capability.provider==='local'){const kinds=studio.capability.availableKinds||[],ready=kinds.length?(studio.capability.online?' 已就绪：':' 支持任务：')+kinds.map(k=>jobNames[k]).join('、')+'。':'';return notice(esc(studio.capability.message)+ready+(kinds.length<4?' 其余功能仍在准备。':'')+' 本机任务经私有云端交给已配对电脑。'+(studio.capability.openaiAvailable?'识别和建议可按次选择 OpenAI。':''))}return studioReady()?'':notice('AI 服务尚未配置，你可以先完善偏好和整理衣橱。')}
function studioConsent(id,text){return `<label class="ai-consent" for="${id}"><input id="${id}" type="checkbox"><span>${text.replaceAll('OpenAI',studioProvider())}</span></label>`}
function studioBusy(kind){return studio.jobs.some(j=>j.kind===kind&&(['queued','processing'].includes(j.status)||studio.running.has(j.id)))}
function studioTime(value){return new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai'}).format(new Date(value))}
async function loadStudio(){if(!state.user)return;const [cap,pref,jobs,feedback]=await Promise.all([api('/api/ai/capabilities'),api('/api/ai/preferences'),api('/api/ai/jobs'),api('/api/ai/feedback')]);studio.feedback=feedback.feedback;studio.capability=cap;if(!studio.loaded)studio.preferences=pref.preferences;studio.jobs=jobs.jobs;studio.loaded=true;studio.error=''}
async function refreshStudioJobs(){const [jobs,cap]=await Promise.all([api('/api/ai/jobs'),api('/api/ai/capabilities')]);studio.jobs=jobs.jobs;studio.capability=cap}
function studioSafeRender(){if(!state.user||state.loading||!['stylist','fitting'].includes(route))return;const taskPanel=$('#ai-task-panel');if(taskPanel)studio.tasksExpanded[route]=taskPanel.open;const checked=[...document.querySelectorAll('.ai-consent input:checked')].map(e=>e.id),active=document.activeElement,focus=active?.id,start=active?.selectionStart,end=active?.selectionEnd;render();for(const id of checked){const el=document.getElementById(id);if(el)el.checked=true}const el=focus&&document.getElementById(focus);if(el){el.focus({preventScroll:true});if(typeof start==='number'&&el.setSelectionRange)try{el.setSelectionRange(start,end)}catch{}}}
async function studioCreate(kind,{file,garmentIds=[],consent=false,prompt='',provider,product,productAnalysis}={}){
  const request={kind,garmentIds,consent,prompt,provider,product,productAnalysis,city:state.city,scene:state.scene,style:state.style};
  studio.pendingCreates ??= new Map();
  const signature=JSON.stringify(request);
  let attempt=studio.pendingCreates.get(kind);
  if(!attempt||attempt.signature!==signature||attempt.file!==file){
    attempt={signature,file,key:crypto.randomUUID()};
    studio.pendingCreates.set(kind,attempt);
  }
  request.idempotencyKey=attempt.key;
  const options={method:'POST'};
  if(file){const body=new FormData();body.set('request',JSON.stringify(request));body.set('image',file,file.name||'photo.jpg');options.body=body}else options.body=JSON.stringify(request);
  const {job}=await api('/api/ai/jobs',options);
  if(studio.pendingCreates.get(kind)===attempt)studio.pendingCreates.delete(kind);
  studio.jobs=[job,...studio.jobs.filter(j=>j.id!==job.id)];const panel=$('#ai-task-panel');if(panel)panel.open=true;return job;
}
async function studioRun(job){
  if(studio.running.has(job.id))return job;
  studio.running.add(job.id);if(job.provider!=='local')job.status='processing';studioSafeRender();
  try{const result=await api(`/api/ai/jobs/${job.id}/run`,{method:'POST'});studio.jobs=[result.job,...studio.jobs.filter(j=>j.id!==job.id)];if(result.job.status==='failed')throw new Error(result.job.error);if(result.job.provider==='local'){let current=result.job;const deadline=Date.now()+1800000;while(['queued','processing'].includes(current.status)&&Date.now()<deadline){await new Promise(resolve=>setTimeout(resolve,3000));const result=await api(`/api/ai/jobs/${job.id}`);current=result.job;studio.jobs=[current,...studio.jobs.filter(j=>j.id!==job.id)];studioSafeRender();const status=$('#ai-garment-status');if(status&&current.garmentIds?.[0]&&$('#garment-status')?.dataset.id===current.garmentIds[0])status.innerHTML=studioDetailJob(current,current.garmentIds[0]);const upload=$('#ai-upload-status');if(upload&&current.kind==='analyze')upload.textContent=current.stage||jobStatus[current.status]}if(current.status==='cancelled')return current;if(current.status==='failed')throw new Error(current.error);if(current.status!=='succeeded')throw new Error('任务尚未完成，可稍后在任务记录中查看。');return current}return result.job}
  catch(error){try{await refreshStudioJobs()}catch{}throw error}
  finally{studio.running.delete(job.id);studioSafeRender()}
}
function studioActive(job){return ['queued','processing'].includes(job.status)}
function studioJobStatus(job){
  if(job.status==='queued'&&job.provider==='local'){
    return studio.capability?.status==='offline'?'等待电脑上线':studio.capability?.status==='paused'?'等待恢复领取':'本机排队中';
  }
  if(job.status==='processing'&&job.provider==='local'&&studio.capability?.status==='offline')return '本机连接中断，等待恢复';
  return job.stage||jobStatus[job.status]||'状态未知';
}
function studioTaskPanel(kinds=Object.keys(jobNames),title='AI 任务'){
  const count=studio.jobs.filter(job=>kinds.includes(job.kind)&&studioActive(job)).length;
  return `<details class="panel ai-task-panel ${kinds.length===1?'ai-task-panel-fitting':''}" id="ai-task-panel" ${(studio.tasksExpanded[route]??count>0)?'open':''}>
    <summary>${title}${count?` · ${count} 项待完成`:''}</summary>
    <div class="ai-task-toolbar"><p>任务随账号同步，关闭网页后可回来查看。</p>
      <button class="button secondary" data-ai-action="refresh">刷新任务</button></div>
    ${studioHistory(kinds)}
  </details>`;
}
function studioCloudChoice(id){
  return studio.capability?.openaiAvailable?studioConsent(id,'本次改用 GPT‑6.2 Sol，同意将所需资料发送给 OpenAI，API 按用量计费。'):'';
}
function studioFeedbackButton(job,outfit){
  const saved=studio.feedback.find(f=>f.jobId===job.id&&f.outfitId===outfit.id);
  return `<button class="button secondary" data-ai-feedback="${job.id}" data-outfit-id="${outfit.id}">${saved?(saved.reaction==='like'?'已喜欢 · 编辑反馈':'已不喜欢 · 编辑反馈'):'评价这套搭配'}</button>`;
}
function studioOpenFeedback(jobId,outfitId){
  const saved=studio.feedback.find(f=>f.jobId===jobId&&f.outfitId===outfitId);
  openDialog(`${dialogHead('这套搭配怎么样？')}<form id="ai-feedback-form" data-job-id="${jobId}" data-outfit-id="${outfitId}">
    <fieldset class="ai-goals"><legend>你的评价</legend>
      <label><input type="radio" name="reaction" value="like" required ${saved?.reaction==='like'?'checked':''}>喜欢</label>
      <label><input type="radio" name="reaction" value="dislike" required ${saved?.reaction==='dislike'?'checked':''}>不喜欢</label>
    </fieldset>
    <fieldset class="ai-goals"><legend>原因（可多选）</legend>${['版型','配色','场景','舒适度','其他'].map(d=>`<label><input type="checkbox" name="dimension" value="${d}" ${saved?.dimensions?.includes(d)?'checked':''}>${d}</label>`).join('')}</fieldset>
    <label for="ai-feedback-reason">补充原因（可选）</label>
    <textarea class="input" id="ai-feedback-reason" name="reason" rows="3" maxlength="240" placeholder="例如：颜色喜欢，但这套不适合通勤">${esc(saved?.reason||'')}</textarea>
    <p class="field-help">后续 AI 建议会参考近期反馈和当时的穿搭场景。</p>
    <div class="ai-job-actions"><button class="button primary" type="submit">保存反馈</button>
      ${saved?'<button class="button secondary" type="button" data-ai-action="remove-feedback">撤回反馈</button>':''}</div></form>`);
}

function studioJobActions(job){
  const active=studioActive(job);
  return `<div class="ai-job-actions">
    ${job.status==='queued'&&job.provider!=='local'?`<button class="button secondary" data-ai-run="${job.id}">开始处理</button>`:''}
    ${active?`<button class="button secondary" data-ai-action="cancel" data-job-id="${job.id}">取消任务</button>`:''}
    ${job.status==='failed'?`<button class="button secondary" data-ai-action="retry" data-job-id="${job.id}">${job.needsPhoto?'重新选择照片':'重试任务'}</button>`:''}
    ${job.kind==='advice'&&job.status==='succeeded'?`<button class="button secondary" data-ai-action="view-advice" data-job-id="${job.id}">查看搭配</button>`:''}
    ${['analyze','cutout'].includes(job.kind)&&job.status==='succeeded'&&item(job.garmentIds?.[0])?`<button class="button secondary" data-ai-action="review-garment" data-job-id="${job.id}">查看衣物结果</button>`:''}
    ${!active?`<button class="text-button danger" data-ai-delete="${job.id}">删除记录</button>`:''}
  </div>`;
}
function studioHistory(kind){const jobs=studio.jobs.filter(j=>kind.includes(j.kind));return jobs.length?`<div class="ai-history">${jobs.map(job=>`<article class="ai-history-item"><div class="ai-job-heading"><h3>${job.product?'商品试衣':jobNames[job.kind]||'AI 任务'}</h3><span class="ai-status" role="status">${esc(studioJobStatus(job))}</span></div>${job.product?`<p class="ai-job-product">${esc(job.product.title)} · ${esc(job.product.category)}</p>`: ''}<p class="ai-meta">${studioTime(job.createdAt)} · ${esc(job.model||'')}</p>${job.status==='succeeded'&&job.image?`<img class="ai-result-image" src="${job.image}" alt="${job.kind==='tryon'?'AI 生成的本人试衣效果':'AI 生成的透明背景衣物图'}" loading="lazy"><p class="field-help">${esc(job.result?.label||'AI 生成内容')}</p>`:''}${job.kind==='analyze'&&job.status==='succeeded'&&job.result?`<p>${esc(job.result.name)} · ${esc(job.result.category)} · ${esc(job.result.color)}</p><p class="field-help">${esc(job.result.notes)}</p>`:''}${job.error?`<p class="error" role="alert">${esc(job.error)}</p>`:''}${job.status==='processing'?'<p class="field-help">后台正在处理。可以关闭页面，稍后登录同一账号查看。</p>':''}${studioJobActions(job)}</article>`).join('')}</div>`:'<p class="ai-empty-history">生成结果会保存在当前账号，换设备可查看。</p>'}
function aiStylist(){const p=studio.preferences;const eligible=studio.jobs.filter(j=>j.kind==='advice'&&j.status==='succeeded'&&j.result);const job=eligible.find(j=>j.id===studio.adviceJobId)||eligible[0];return `${heading('比例、版型，都照顾到。','从你的真实衣橱出发，结合身形偏好和天气，给出具体穿法。')}${studioNotice()}${studioTaskPanel()}${studio.error?notice(esc(studio.error)):''}<div class="ai-stylist-layout"><section class="panel ai-preferences"><h2>你的穿搭偏好</h2><p>按自己的感受填写，所有身形信息均可留空。</p><form id="ai-preferences-form"><label for="ai-height">身高（厘米，可选）</label><input class="input" id="ai-height" name="height" type="number" min="100" max="230" inputmode="numeric" value="${p.height??''}" placeholder="不填写也可以推荐"><div class="form-columns"><div><label for="ai-fit">喜欢的版型</label><select class="input" id="ai-fit" name="fit">${options(['不限定','合身','宽松','修身'],p.fit)}</select></div><div><label for="ai-proportions">自述身形比例</label><select class="input" id="ai-proportions" name="proportions">${options(['不填写','上身偏长','下身偏长','肩部较宽','肩部较窄'],p.proportions)}</select></div></div><fieldset class="ai-goals"><legend>希望穿出什么效果</legend>${['显高','突出腰线','平衡比例','修饰肩线','舒适活动','保暖'].map(g=>`<label><input type="checkbox" name="goals" value="${g}" ${p.goals.includes(g)?'checked':''}>${g}</label>`).join('')}</fieldset><label for="ai-colors">喜欢的颜色</label><input class="input" id="ai-colors" name="favoriteColors" maxlength="100" value="${esc(p.favoriteColors)}" placeholder="例如：深蓝、白色"><label for="ai-avoid-colors">想避开的颜色</label><input class="input" id="ai-avoid-colors" name="avoidColors" maxlength="100" value="${esc(p.avoidColors)}" placeholder="可选"><label for="ai-notes">其他版型或穿着偏好</label><textarea class="input" id="ai-notes" name="notes" rows="3" maxlength="300" placeholder="例如：喜欢高腰，避免紧领口">${esc(p.notes)}</textarea><p id="ai-preference-status" class="field-help" role="status"></p><button class="button secondary block" type="submit">保存个人偏好</button></form></section><div class="ai-advice-main"><section class="panel ai-advice-request"><h2>今天想怎么穿？</h2><p>当前城市 ${esc(state.user?.location?.name||state.cities.find(c=>c.id===state.city)?.name||'')} · ${esc(state.scene)} · ${esc(state.style)}</p><label for="ai-prompt">本次需求</label><textarea id="ai-prompt" class="input" rows="3" maxlength="400" placeholder="例如：明天通勤，想显高一些，外套敞开穿也协调">${esc(studio.prompt)}</textarea>${studioConsent('ai-advice-consent','同意使用衣物属性、城市天气、偏好与近期搭配反馈生成建议。')}${studioCloudChoice('ai-advice-cloud')}<button class="button primary" data-ai-action="advice" ${(!studioReady('advice')&&!studio.capability?.openaiAvailable)||studioBusy('advice')||!state.garments.length?'disabled':''}>${icon('spark')}${studioBusy('advice')?'搭配任务已提交':'生成 AI 个性化建议'}</button><p class="field-help">先保存偏好再生成。只有点击生成才调用 AI；每个账号每天最多 30 次识别或建议、10 次抠图或试衣。</p></section>${job?studioAdviceResult(job):empty('让你的衣服，有更合适的穿法。','填写偏好后生成建议。AI 会解释腰线、配色、版型和上下装比例。')}</div></div>`}
function studioAdviceResult(job){const result=job.result;return `<section class="ai-advice-result"><h2>这次，为你这样搭</h2><p class="ai-summary">${esc(result.summary)}</p><p class="ai-meta">${studioTime(job.createdAt)} · ${esc(result.weather?.cityName||'')} · ${esc(result.weather?.dataTime?.replace('T',' ')||'')} · ${esc(result.weather?.source||'')} ${result.weather?.stale?'· 历史缓存':''}</p>${result.outfits.map((o,index)=>`<article class="panel ai-outfit"><h3>${esc(o.title)}</h3><div class="ai-outfit-images">${o.items.map(item).filter(Boolean).map(g=>`<figure>${img(g.image,g.name)}<figcaption>${esc(g.name)}</figcaption></figure>`).join('')}</div><p>${esc(o.reason)}</p><ul>${o.stylingTips.map(t=>`<li>${esc(t)}</li>`).join('')}</ul>${o.missing.length?`<p class="missing-items">衣橱还缺：${o.missing.map(esc).join('、')}。这是部分搭配。</p>`:''}<div class="ai-job-actions ai-outfit-actions"><button class="button secondary" data-ai-save="${job.id}" data-outfit-index="${index}">${icon('heart')}收藏搭配</button><button class="button primary" data-ai-try="${job.id}" data-outfit-index="${index}">用照片试穿${studioLimit()===1?'其中一件':'这套'}</button>${studioFeedbackButton(job,o)}</div></article>`).join('')}${result.personalTips?.length?`<div class="ai-personal-tips"><h3>适合你的穿法</h3><ul>${result.personalTips.map(t=>`<li>${esc(t)}</li>`).join('')}</ul></div>`:''}</section>`}
fitting=function(){const usable=state.garments.filter(g=>g.status==='可穿'&&(studio.capability?.provider!=='local'||g.category!=='鞋履'));return `${heading('把喜欢的搭配，穿到照片里。','上传本人清晰照片，选择衣橱单品，生成一张二维试衣效果图。')}${studioNotice()}${studioTaskPanel(['tryon'],'照片试衣任务')}${studio.error?notice(esc(studio.error)):''}<section class="panel ai-tryon"><div class="ai-person-photo"><h2>本人照片</h2><label class="ai-photo-upload" for="ai-person-file">${studio.photoURL?`<img src="${studio.photoURL}" alt="本次试衣的本人照片预览">`:icon('camera')}<span>${studio.photo?esc(studio.photo.name):'选择正面、光线清晰的照片'}</span><input id="ai-person-file" type="file" accept="image/jpeg,image/png,image/webp"></label><p class="field-help">支持 JPG、PNG、WebP；较大的手机照片会在本机缩小至 2MB 内。原照临时上传，任务结束后删除。</p></div><div><h2>选择要试穿的衣物</h2><p>${studio.capability?.provider==='local'?'本机试衣每次一件，支持上装、外套、下装和连衣裙。请使用单件平铺衣物图与无遮挡的正面站立照。':'每次最多 4 件。'}</p><div class="ai-garment-picker">${usable.map(g=>`<label class="ai-garment-choice"><input type="checkbox" name="tryonGarment" value="${g.id}" ${studio.selected.includes(g.id)?'checked':''}>${img(g.image,g.name,'loading="lazy"')}<span>${esc(g.name)}</span></label>`).join('')||'<p>请先在衣橱添加可穿衣物。</p>'}</div>${studioConsent('ai-tryon-consent','我有权使用本次人物照片，同意将它及选中衣物图片发送给 OpenAI 生成试衣效果，并将结果保存在当前账号。')}<button class="button primary" data-ai-action="tryon" ${!studioReady('tryon')||studioBusy('tryon')||!usable.length?'disabled':''}>${icon('spark')}${studioBusy('tryon')?'试衣任务已提交':'生成照片试衣效果'}</button><p class="field-help">这是 AI 生成的外观预览，可能与实物存在差异，不能用来判断尺码或真实合身程度。提交后可离开页面，电脑需要保持运行。</p></div></section>`};
const studioBaseToday=today;
today=function(){return studioBaseToday().replace('<div class="section-title"><div class="section-title-left">',`<div class="ai-today-link"><div><strong>想让搭配更适合自己的比例？</strong><p>告诉 AI 你的版型与显高偏好，获得具体穿法。</p></div><button class="button secondary" data-nav="stylist">打开 AI 搭配顾问</button></div><div class="section-title"><div class="section-title-left">`)};
const studioBasePreferences=preferences;
preferences=function(){studioBasePreferences();$('#dialog-content .dialog-body').insertAdjacentHTML('beforeend','<button class="button secondary block" data-ai-action="open-preferences">编辑显高、比例与版型偏好</button>')};
const studioBaseUpload=uploadDialog;
uploadDialog=function(){studio.uploadJob=null;studioBaseUpload();$('#garment-form .upload-area').insertAdjacentHTML('afterend',`<div class="ai-upload-tools">${studioNotice()}${studioConsent('ai-upload-consent','同意使用本次衣物图片识别属性。')}${studioCloudChoice('ai-upload-cloud')}<button type="button" class="button secondary" data-ai-action="analyze-upload" ${(studioReady('analyze')||studio.capability?.openaiAvailable)?'':'disabled'}>${icon('spark')}AI 识别并填写</button><p id="ai-upload-status" class="field-help" role="status">识别后请核对名称、颜色和厚薄。保存衣物后可继续抠图。</p></div>`)};
const studioBaseDetail=detail;
detail=function(id){studioBaseDetail(id);const g=item(id);if(!g)return;const latest=studio.jobs.find(j=>j.garmentIds?.[0]===id&&['cutout','analyze'].includes(j.kind));$('#dialog-content .dialog-body').insertAdjacentHTML('beforeend',`<section class="ai-detail-tools"><h3>识别与抠图</h3>${studioNotice()}<p>保留原图。AI 结果需核对后再采用。</p>${g.cutout?`<div class="ai-comparison"><figure>${img(g.originalImage,g.name+'原图')}<figcaption>原始照片</figcaption></figure><figure>${img(g.cutout,g.name+'抠图')}<figcaption>已采用的抠图</figcaption></figure>`:''}${studioConsent('ai-garment-consent','同意使用这件衣物的原图进行处理。')}${studioCloudChoice('ai-garment-cloud')}<div class="ai-job-actions"><button class="button secondary" data-ai-garment="${g.id}" data-kind="analyze" ${(studioReady('analyze')||studio.capability?.openaiAvailable)?'':'disabled'}>识别属性</button><button class="button secondary" data-ai-garment="${g.id}" data-kind="cutout" ${studioReady('cutout')?'':'disabled'}>生成透明背景抠图</button></div><div id="ai-garment-status" role="status">${latest?studioDetailJob(latest,g.id):''}</div></section>`)};
function studioDetailJob(job,id){return `<p class="field-help">${jobNames[job.kind]} · ${esc(studioJobStatus(job))}${job.error?'：'+esc(job.error):''}</p>${job.status==='succeeded'?`${job.image?`<img class="ai-cutout-preview" src="${job.image}" alt="待确认的 AI 抠图结果">`:''}${job.kind==='analyze'?`<p>${esc(job.result?.name)} · ${esc(job.result?.color)} · ${esc(job.result?.category)} · ${warmthNames[job.result?.warmth]||''}</p><p class="field-help">${esc(job.result?.notes||'')}</p>`:`<p class="field-help">${esc(job.result?.label||'')}</p>`}<button class="button primary" data-ai-apply="${job.id}" data-garment-id="${id}">${job.kind==='analyze'?'确认采用识别属性':'确认采用这张抠图'}</button>`:studioJobActions(job)}`}
async function studioPreparePhoto(file){
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>20*1024*1024)throw new Error('请选择 20MB 内的 JPG、PNG 或 WebP 图片。');
  if(file.size<=2*1024*1024){const url=await readImage(file);URL.revokeObjectURL(url);return file}
  const source=await createImageBitmap(file);try{const scale=Math.min(1,1600/Math.max(source.width,source.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(source.width*scale));canvas.height=Math.max(1,Math.round(source.height*scale));const context=canvas.getContext('2d');context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(source,0,0,canvas.width,canvas.height);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.88));if(!blob||blob.size>2*1024*1024)throw new Error('照片仍然过大，请先缩小后上传。');return new File([blob],'试衣照片.jpg',{type:'image/jpeg'})}finally{source.close()}
}
function studioDraft(form){const data=new FormData(form);return {height:data.get('height')?Number(data.get('height')):null,fit:data.get('fit'),proportions:data.get('proportions'),goals:data.getAll('goals'),favoriteColors:data.get('favoriteColors'),avoidColors:data.get('avoidColors'),notes:data.get('notes')}}
document.addEventListener('input',event=>{if(event.target.id==='ai-prompt')studio.prompt=event.target.value;if(event.target.closest('#ai-preferences-form'))studio.preferences=studioDraft($('#ai-preferences-form'))});
document.addEventListener('change',event=>{const el=event.target;if(el.id==='ai-person-file')action(async()=>{const photo=await studioPreparePhoto(el.files[0]);if(studio.photoURL)URL.revokeObjectURL(studio.photoURL);studio.photo=photo;studio.photoURL=URL.createObjectURL(photo);studioSafeRender()});if(el.name==='tryonGarment'){if(el.checked){if(studio.selected.length>=studioLimit()){el.checked=false;toast(`本次最多选择 ${studioLimit()} 件衣物。`);return}studio.selected.push(el.value)}else studio.selected=studio.selected.filter(id=>id!==el.value)}if(el.id==='garment-file'){studio.uploadJob=null;const status=$('#ai-upload-status');if(status)status.textContent='识别后请核对名称、颜色和厚薄。保存衣物后可继续抠图。'}});
document.addEventListener('submit',event=>{if(event.target.id!=='ai-preferences-form')return;event.preventDefault();action(async()=>{const form=event.target,button=form.querySelector('[type=submit]');button.disabled=true;try{const result=await api('/api/ai/preferences',{method:'PUT',body:JSON.stringify(studioDraft(form))});studio.preferences=result.preferences;$('#ai-preference-status').textContent='偏好已保存到当前账号。';toast('显高、版型和比例偏好已保存。')}finally{button.disabled=false}})});
document.addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;const handled=button.dataset.aiAction||button.dataset.aiGarment||button.dataset.aiApply||button.dataset.aiRun||button.dataset.aiDelete||button.dataset.aiSave||button.dataset.aiTry||button.dataset.aiFeedback;if(!handled)return;action(async()=>{
  if(button.dataset.aiFeedback){studioOpenFeedback(button.dataset.aiFeedback,button.dataset.outfitId);return}
  if(button.dataset.aiSave||button.dataset.aiTry){const job=studio.jobs.find(j=>j.id===(button.dataset.aiSave||button.dataset.aiTry)),outfit=job?.result?.outfits[Number(button.dataset.outfitIndex)];if(!outfit)return;if(button.dataset.aiTry){studio.selected=outfit.items.filter(id=>item(id)?.status==='可穿').slice(0,studioLimit());navigate('fitting');return}await api('/api/favorites',{method:'POST',body:JSON.stringify({title:outfit.title,items:outfit.items})});await loadCloud();toast('AI 搭配已收藏到账号。');return}
  if(button.dataset.aiDelete){const id=button.dataset.aiDelete;openDialog(`${dialogHead('删除这次 AI 任务？')}<p>任务记录、临时上传照片和生成结果将被删除。已采用到衣橱的抠图会保留。</p><button class="button secondary danger" data-ai-action="confirm-delete" data-job-id="${id}">确认删除任务与结果</button>`);return}
  if(button.dataset.aiRun){const job=studio.jobs.find(j=>j.id===button.dataset.aiRun);if(job)await studioRun(job);return}
  if(button.dataset.aiApply){button.disabled=true;try{await api(`/api/ai/jobs/${button.dataset.aiApply}/apply`,{method:'POST',body:JSON.stringify({garmentId:button.dataset.garmentId})});await loadCloud();detail(button.dataset.garmentId);render();toast('已更新衣物，原始照片仍保留。')}finally{button.disabled=false}return}
  if(button.dataset.aiGarment){if(!$('#ai-garment-consent')?.checked)throw new Error('请先确认本次将衣物原图发送给 AI。');const id=button.dataset.aiGarment,kind=button.dataset.kind;button.disabled=true;try{const job=await studioCreate(kind,{garmentIds:[id],consent:true,provider:kind==='analyze'&&$('#ai-garment-cloud')?.checked?'openai':undefined});$('#ai-garment-status').innerHTML='<p class="field-help">任务已提交，等待本机处理…</p>';const result=await studioRun(job);const status=$('#ai-garment-status');if(status&&$('#garment-status')?.dataset.id===id)status.innerHTML=studioDetailJob(result,id)}catch(error){const status=$('#ai-garment-status');if(status)status.textContent=error.message;throw error}finally{button.disabled=false}return}
  switch(button.dataset.aiAction){
    case 'open-preferences':$('#dialog').close();navigate('stylist');break;
    case 'review-garment':{const job=studio.jobs.find(j=>j.id===button.dataset.jobId);if(job?.garmentIds?.[0]){detail(job.garmentIds[0]);const status=$('#ai-garment-status');if(status)status.innerHTML=studioDetailJob(job,job.garmentIds[0])}break}
    case 'view-advice':studio.adviceJobId=button.dataset.jobId;navigate('stylist');$('.ai-advice-result')?.scrollIntoView({block:'start'});break;
    case 'cancel':{
      button.disabled=true;
      try{const {job}=await api(`/api/ai/jobs/${button.dataset.jobId}/cancel`,{method:'POST'});studio.jobs=studio.jobs.map(j=>j.id===job.id?job:j);
        studioSafeRender();const status=$('#ai-garment-status');if(status&&$('#garment-status')?.dataset.id===job.garmentIds[0])status.innerHTML=studioDetailJob(job,job.garmentIds[0]);
        toast(job.status==='cancelled'?'任务已取消。':'任务已经结束。');
      }finally{button.disabled=false}
      break;
    }
    case 'retry':{
      const prior=studio.jobs.find(j=>j.id===button.dataset.jobId);
      if(!prior)return;
      if(prior.product){await productRetryTryon(prior.product);break}
      if(prior.needsPhoto){
        if(prior.kind==='tryon'){if(studio.photoURL)URL.revokeObjectURL(studio.photoURL);studio.photo=null;studio.photoURL='';studio.selected=prior.garmentIds.filter(id=>item(id)?.status==='可穿').slice(0,studioLimit());navigate('fitting');toast('请重新选择本人照片并提交。')}
        else{uploadDialog();toast('请重新选择衣物照片。')}
        break;
      }
      button.disabled=true;
      try{const {job}=await api(`/api/ai/jobs/${prior.id}/retry`,{method:'POST'});studio.jobs=studio.jobs.map(j=>j.id===job.id?job:j);studioSafeRender();toast('已重新加入队列。');await studioRun(job)}
      finally{button.disabled=false}
      break;
    }
    case 'remove-feedback':{const form=$('#ai-feedback-form');await studioSaveFeedback(form,'DELETE');break}
    case 'refresh':await refreshStudioJobs();studioSafeRender();break;
    case 'confirm-delete':await api(`/api/ai/jobs/${button.dataset.jobId}`,{method:'DELETE'});$('#dialog').close();await refreshStudioJobs();studioSafeRender();toast('任务与结果已删除。');break;
    case 'analyze-upload':{const file=$('#garment-file').files[0];if(!file)throw new Error('请先选择衣物照片。');if(!$('#ai-upload-consent')?.checked)throw new Error('请先确认将本次衣物图片发送给 AI。');button.disabled=true;const photoInput=$('#garment-file');photoInput.disabled=true;try{$('#ai-upload-status').textContent='正在识别，可稍后在任务记录查看…';const job=await studioCreate('analyze',{file,consent:true,provider:$('#ai-upload-cloud')?.checked?'openai':undefined});const result=await studioRun(job);if($('#garment-file')!==photoInput||result.status!=='succeeded')return;studio.uploadJob=result;const r=result.result;for(const [field,value] of Object.entries({name:r.name,category:r.category,color:r.color,warmth:r.warmth,style:r.style}))$('#garment-'+field).value=value;$('#ai-upload-status').textContent=`已填写，识别置信度 ${Math.round(r.confidence*100)}%。${r.notes} 请核对后保存。`}catch(error){const status=$('#ai-upload-status');if(status)status.textContent=error.message;throw error}finally{button.disabled=false;photoInput.disabled=false}break}
    case 'advice':{if(!$('#ai-advice-consent')?.checked)throw new Error('请先确认本次发送衣橱属性、天气和偏好。');button.disabled=true;try{await api('/api/ai/preferences',{method:'PUT',body:JSON.stringify(studio.preferences)});const job=await studioCreate('advice',{consent:true,prompt:studio.prompt,provider:$('#ai-advice-cloud')?.checked?'openai':undefined});studio.adviceJobId=null;const result=await studioRun(job);if(result.status==='succeeded')toast('AI 个性化建议已保存到账号。')}finally{button.disabled=false}break}
    case 'tryon':{
      if(!studio.photo)throw new Error('请先选择本人照片。');
      if(!studio.selected.length)throw new Error('请至少选择一件可穿衣物。');
      if(!$('#ai-tryon-consent')?.checked)throw new Error('请先确认有权使用照片并同意本次 AI 处理。');
      button.disabled=true;
      try{
        const job=await studioCreate('tryon',{file:studio.photo,garmentIds:studio.selected,consent:true});
        if(job.provider==='local'){
          studioSafeRender();
          toast('照片试衣已加入本机队列，可稍后在任务记录里查看。');
        }else{
          const result=await studioRun(job);
          if(result.status==='succeeded')toast('试衣效果已生成并保存在账号中。');
        }
      }finally{button.disabled=false}
      break;
    }
  }
})});
async function studioSaveFeedback(form,method='PUT'){
  const {jobId,outfitId}=form.dataset;
  const data=new FormData(form);
  const submit=form.querySelector('[type=submit]');
  submit.disabled=true;
  try{
    await api(`/api/ai/feedback/${jobId}/${outfitId}`,method==='DELETE'?{method}:{method,body:JSON.stringify({
      reaction:data.get('reaction'),dimensions:data.getAll('dimension'),reason:data.get('reason')
    })});
    studio.feedback=(await api('/api/ai/feedback')).feedback;
    $('#dialog').close();studioSafeRender();toast(method==='DELETE'?'已撤回反馈。':'已保存反馈，下次搭配会参考。');
  }finally{submit.disabled=false}
}
document.addEventListener('submit',event=>{
  if(event.target.id!=='ai-feedback-form')return;
  event.preventDefault();action(()=>studioSaveFeedback(event.target));
});
const studioBaseLoadCloud=loadCloud;
loadCloud=async function(){await studioBaseLoadCloud();try{await loadStudio()}catch(error){studio.error='AI 工作区暂时无法读取：'+error.message}studio.selected=studio.selected.filter(id=>item(id)?.status==='可穿')};
let studioRefreshing=false;
setInterval(()=>{
  if(!state.user||state.offline||document.visibilityState!=='visible'||studioRefreshing||!['stylist','fitting','import'].includes(route)&&!studio.jobs.some(studioActive))return;
  studioRefreshing=true;
  const before=JSON.stringify([studio.jobs,studio.capability?.status,studio.capability?.availableKinds,studio.capability?.openaiAvailable]);
  refreshStudioJobs().then(()=>{
    if(route==='import')productAnalysisRefresh();
    if(before!==JSON.stringify([studio.jobs,studio.capability?.status,studio.capability?.availableKinds,studio.capability?.openaiAvailable]))studioSafeRender();
  }).catch(()=>{}).finally(()=>{studioRefreshing=false});
},8000);
