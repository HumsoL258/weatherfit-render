'use strict';
const embeddedOptions=new URLSearchParams(location.search);
if(embeddedOptions.get('app')==='android')document.body.dataset.platform='android';
if(embeddedOptions.get('tool')==='schedule')document.body.dataset.tool='schedule';
const state={user:null,cities:[],garments:[],favorites:[],outfits:[],weather:null,plan:null,planDay:'today',planSelection:'',city:'hangzhou',style:'简约自然',scene:'日常通勤',outfit:0,loading:true,recommending:false,error:'',weatherError:'',lastSync:null,offline:false};
let route='today',category='全部',search='',toastTimer,requestVersion=0,selectedGarment='',fitStage='idle',fitTimer;
const navItems=[['today','home','今日穿搭'],['wardrobe','hanger','我的衣橱'],['stylist','spark','AI 搭配'],['fitting','camera','试衣建模'],['import','link','发现好衣'],['saved','heart','我的收藏']];
const warmthNames={1:'轻薄',2:'适中',3:'较厚',4:'厚实保暖'};
const $main=$('#main');
function imageURL(src){return /^(\/api\/garments\/[a-f0-9-]{36}\/(?:image|cutout)|assets\/[a-z0-9-]+\.jpg)$/.test(src||'')?src:'assets/knit.jpg'}
function img(src,alt,extra=''){
  const path=imageURL(src);
  const cloud=path.startsWith('/api/garments/');
  const source=state.offline&&cloud?'assets/thumbnail-placeholder.svg':path;
  return `<img src="${source}" alt="${esc(alt)}" ${cloud?`data-cloud-image="${path}"`:''} ${extra}>`;
}
function options(values,selected){return values.map(v=>`<option ${v===selected?'selected':''}>${esc(v)}</option>`).join('')}
function cityOptions(){const current=weatherLocation(),cities=state.cities.some(c=>c.id===current?.id)?state.cities:[current,...state.cities].filter(Boolean);return cities.map(c=>`<option value="${esc(c.id)}" ${state.city===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}
function dateLabel(){return new Intl.DateTimeFormat('zh-CN',{timeZone:weatherLocation()?.timezone||'Asia/Shanghai',month:'long',day:'numeric',weekday:'long'}).format(new Date())}
function timeLabel(value){if(!value)return '';return new Intl.DateTimeFormat('zh-CN',{timeZone:weatherLocation()?.timezone||'Asia/Shanghai',hour:'2-digit',minute:'2-digit'}).format(new Date(value))}
function toast(message){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').classList.add('show');toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4500)}
const localOffline = typeof offline==='undefined' ? null : offline;
function connectionError(){const error=new Error('连接暂时中断，请检查网络后重试。');error.offline=true;return error}
function unavailable(error){return error.offline||error.status>=500}
async function api(path,options={}){
  const headers=new Headers(options.headers);
  if(options.body&&!(options.body instanceof FormData))headers.set('Content-Type','application/json');
  const isRead=!options.method||options.method==='GET';
  const controller=isRead&&!options.signal?new AbortController():null;
  const coreRead=['/api/me','/api/auth/status','/api/garments','/api/favorites'].includes(path);
  const timeout=controller?setTimeout(()=>controller.abort(),coreRead?6500:25000):null;
  try{
    let response;
    try{response=await fetch(path,{...options,headers,...(controller?{signal:controller.signal}:{}),credentials:'same-origin',cache:'no-store'})}
    catch(error){if(options.signal?.aborted)throw error;throw connectionError()}
    if(response.status===401&&state.user){
      await localOffline?.clear();
    }
    let result;
    try{result=await response.json()}catch{
      if(controller?.signal.aborted)throw connectionError();
      const error=new Error('服务响应异常，请刷新页面重试。');error.status=response.status;throw error;
    }
    if(!response.ok){const error=new Error(result.error||'操作失败，请重试。');error.code=result.code;error.status=response.status;throw error}
    return result;
  } finally { if(timeout)clearTimeout(timeout) }
}
async function action(fn){try{await fn()}catch(error){toast(error.message)}}
function heading(title,desc,button=''){return `<div class="page-heading"><div><h1>${title}</h1><p>${desc}</p></div>${button}</div>`}
function empty(title,desc,button=''){return `<div class="empty">${icon('hanger')}<h3>${title}</h3><p>${desc}</p>${button}</div>`}
function addButton(label='添加衣物'){return `<button class="button primary" data-action="add">${icon('plus')}${label}</button>`}
function notice(message){return `<div class="notice">${icon('info')}<span>${message}</span></div>`}
function current(){return state.outfits[state.outfit%Math.max(1,state.outfits.length)]}
function item(id){return state.garments.find(g=>g.id===id)}
function matchingFavorite(o){return state.favorites.find(f=>f.items.length===o.items.length&&f.items.every(id=>o.items.includes(id)))}
function weatherIcon(code){return code===0?'sun':code<=3?'partly':code>=51?'drop':'cloud'}
function renderShell(){const activeRoute=['modeling','fit'].includes(route)?'fitting':route;const title=route==='fit'?'尺寸试穿':route==='modeling'?'三维建模':navItems.find(n=>n[0]===route)?.[2]||'今日穿搭';$('#navigation').innerHTML=navItems.map(([id,i,label])=>`<a href="#${id}" class="nav-link ${activeRoute===id?'active':''}" ${activeRoute===id?'aria-current="page"':''}>${icon(i)}<span>${label}</span>${id==='wardrobe'?`<span class="nav-count">${state.garments.length}</span>`:''}</a>`).join('');$('#page-label').textContent=title;document.title=`${title} · 衣境 WeatherFit`;$('#sync-label').textContent=state.loading?'连接中':(account.guestMode?'访客衣橱':state.user?'账号衣橱 · 云端保存':'请登录');const initial=(state.user?.displayName||'衣').slice(0,1);document.querySelectorAll('.avatar,.top-avatar').forEach(el=>el.textContent=initial);const profile=$('.profile');if(profile){profile.querySelector('strong').textContent=state.user?.displayName||(account.guestMode?'我的衣橱':'登录我的衣橱');profile.querySelector('small').textContent=account.guestMode?'此浏览器的使用空间':state.user?'同一账号 · 跨设备同步':'邮箱或手机验证码';}}
function render(){renderShell();document.body.dataset.session=state.user?'signed-in':'signed-out';document.body.dataset.route=route;if(state.offline){renderOffline();return}if(state.loading){$main.innerHTML=empty('正在打开你的衣橱','正在连接服务，请稍候。');return}if(!state.user&&!state.error&&!account.guestMode){$main.innerHTML=accountLoginPage();return}if(state.error||!state.user){$main.innerHTML=`${heading('云端连接暂时中断','不会把旧的浏览器数据当成云端记录。')}${notice(esc(state.error||'暂时无法打开衣橱，请重试。'))}<button class="button primary" data-action="reload">重新连接</button>`;return}$main.innerHTML=({today:today,stylist:()=>aiStylist(),wardrobe:wardrobe,saved:saved,fitting:fitting,modeling:()=>modelingPage(),fit:()=>fitPage(),import:importPage,profile:()=>heading('我的穿搭档案',account.guestMode?'管理天气城市与穿搭偏好。':'管理天气城市、穿搭偏好与账号登录。','<button class="button primary" type="button" data-action="preferences">编辑档案</button>')}[route]||today)();}
function renderOffline(){
  const stamp=state.lastSync?new Date(state.lastSync).toLocaleString('zh-CN',{hour12:false}):'暂无';
  const isWardrobe=route==='wardrobe';
  const cachedWeather=state.weather;
  const wardrobe=state.lastSync?state.garments.map(g=>`<article class="garment-card">
    <div class="garment-image">${img(g.image,g.name,'loading="lazy"')}</div>
    <div class="garment-card-info"><h3>${esc(g.name)}</h3><p>${esc(g.category)} · ${esc(g.status)} · ${esc(g.color)}</p></div>
  </article>`).join('')||empty('衣橱还是空的','联网后可以添加衣物。'):empty('暂无离线衣橱','联网读取一次衣橱后，这里可以显示已保存的记录。');
  $main.innerHTML=`<section class="notice offline-notice" aria-labelledby="offline-title">
    <div><strong id="offline-title">连接暂时中断</strong><p>以下内容来自本机缓存。修改和同步需要联网。</p></div>
    <button class="button secondary" data-action="reload">重新连接</button>
  </section><nav class="offline-tabs" aria-label="离线页面">
    <a href="#today" ${!isWardrobe?'aria-current="page"':''}>天气</a>
    <a href="#wardrobe" ${isWardrobe?'aria-current="page"':''}>衣橱</a>
  </nav>${isWardrobe?`${heading('我的离线衣橱','上次同步 '+esc(stamp))}<div class="garment-grid">${wardrobe}</div>`:
    `${heading('上次获取的天气',cachedWeather?'仅供参考，请留意数据时间。':'尚无已保存的天气。')}
      ${cachedWeather?`<section class="panel offline-weather"><h2>${esc(cachedWeather.cityName)} · ${Math.round(cachedWeather.temperature)}°C</h2>
      <p>${esc(cachedWeather.description)}</p><p>数据时间 ${esc(cachedWeather.dataTime.replace('T',' '))} · ${esc(cachedWeather.source)}</p></section>`:''}`}
    <button class="text-button" data-action="clear-offline">清除本机缓存</button>`;
  localOffline?.restoreImages($main,state.user.id);
}
function weatherPanel(){const w=state.weather;if(!w)return `<section class="panel weather-loading"><div>${weatherLocationButton()}<h2>${state.weatherError?'暂时无法获取天气':'正在获取最新天气'}</h2><p>${esc(state.weatherError||'获取最新天气和逐小时预报。')}</p></div><button class="button secondary" data-action="refresh" ${state.recommending?'disabled':''}>${icon('refresh')}重试</button></section>`;const apparent=Number.isFinite(w.feelsLike)?w.feelsLike:w.temperature;const tip=apparent<12?'气温偏低，优先做好保暖':w.high-w.low>7?'温差较大，分层穿着更从容':apparent>26?'天气偏暖，轻薄透气更舒适':'天气温和，按体感调整层次';return `<section class="weather-panel panel" aria-label="最新天气"><div><div class="weather-city">${weatherLocationButton()}<span class="sample-tag">${w.stale?'历史缓存 · 天气服务异常':'最新天气'}</span></div><div class="weather-temp"><span class="temperature">${Math.round(w.temperature)}<sup>°</sup></span><div class="weather-condition">${icon(weatherIcon(w.code))}<div><strong>${esc(w.description)}</strong><small>${Math.round(w.low)}° / ${Math.round(w.high)}° · ${Number.isFinite(w.feelsLike)?`体感 ${Math.round(w.feelsLike)}°`:'暂无体感数据'}</small></div></div></div></div><div class="weather-facts"><div><b>${Math.round(w.humidity)}%</b>${icon('drop')}湿度</div><div><b>${Math.round(w.windSpeed)} km/h</b>${icon('wind')}风速</div></div><div class="weather-tip">${icon('leaf')}<div><h3>${tip}</h3><p>${[w.cityName,weatherLocation()?.region].filter(Boolean).map(esc).join(' · ')} · 数据时间 ${esc(w.dataTime.replace('T',' '))}<br><a href="${w.source==='MET Norway'?'https://api.met.no/doc/Locationforecast/2.0':'https://open-meteo.com/'}" target="_blank" rel="noopener noreferrer">${esc(w.source)}</a> · ${esc(w.rangeLabel||'今日')}温度范围 · 模型估算 · ${w.stale?'缓存已过期':`获取于 ${timeLabel(w.fetchedAt)}`}</p></div></div></section>`}
function today(){const o=current(),event=selectedWeatherEvent(),items=o?.items.map(item).filter(Boolean)||[];return `${heading('今天，穿得刚刚好。','根据地点的天气和日程，用你实际拥有的衣物搭配。',`<div class="date-block">${icon('calendar')}${dateLabel()}</div>`)}${weatherPanel()}${weatherPlanPanel()}<div class="section-title"><div class="section-title-left"><h2>从你的衣橱出发</h2><span class="ai-badge">${event?'日程天气推荐':'天气规则推荐'}</span></div><div class="filters">${event?`<span class="weather-plan-scene">${esc(event.scene)}</span>`:`<select id="scene-select" aria-label="穿搭场景">${options(weatherPlanScenes,state.scene)}</select>`}<select id="style-select" aria-label="穿搭风格">${options(['简约自然','活力休闲','经典质感'],state.style)}</select></div></div>${state.recommending?notice('正在根据天气重新搭配…'):''}<div class="main-grid"><div>${o?`<section class="outfit-panel panel"><div class="cloud-look"><div class="outfit-collage">${items.map(g=>img(g.image,g.name)).join('')}</div><div class="cloud-look-caption">${items.length} 件来自你的云端衣橱</div></div><div class="outfit-content"><h3>${esc(o.title)}</h3><p class="outfit-description">${esc(o.scene)} · ${esc(state.style)} · ${o.complete?'单品类别齐全':'部分搭配'}</p><div class="outfit-items">${items.map(g=>`<div class="outfit-item">${img(g.image,g.name)}<div><strong>${esc(g.name)}</strong><small>${esc(g.color)} · ${warmthNames[g.warmth]}</small></div>${icon('check')}</div>`).join('')}</div>${o.missing.length?`<p class="missing-items">衣橱还缺：${o.missing.map(esc).join('、')}。可补充后再生成完整搭配。</p>`:''}<div class="outfit-actions"><button class="button primary" data-save-current>${icon('heart')}${matchingFavorite(o)?'已收藏这套':'收藏这套搭配'}</button><button class="icon-button" data-action="next" aria-label="换一套搭配" ${state.outfits.length<2?'disabled':''}>${icon('refresh')}</button></div><div class="reason">${icon('leaf')}${esc(o.reason)}</div></div></section><div class="outfit-bottom"><span>只使用标记为“可穿”的衣物</span><span>${state.outfit+1} / ${state.outfits.length}</span></div>`:event&&!event.forecast&&!state.recommending?empty('日程时段的预报暂不可用','可刷新天气，或改用当前天气推荐。'):empty(state.weatherError?'等待天气恢复后再搭配':state.garments.length?'暂时没有可穿的衣物':'从第一件喜欢的衣服开始',state.weatherError?'你仍可上传、整理云端衣橱。':state.garments.length?'在衣物详情中将状态改为“可穿”，再刷新推荐。':'上传上装、下装或套装，让推荐有真实衣物可用。',addButton('添加第一件衣服'))}</div><aside class="right-column"><section class="forecast panel"><div class="side-title"><h3>接下来几小时</h3><button class="text-button" data-action="refresh" ${state.recommending?'disabled':''}>刷新天气</button></div><div class="hourly">${state.weather?.hours.slice(0,4).map(h=>`<div class="hour">${esc(h.time.slice(11,16))}${icon(weatherIcon(h.code))}<b>${Math.round(h.temperature)}°</b></div>`).join('')||'<p class="muted">等待天气数据</p>'}</div><div class="forecast-note">${icon('info')}预报与实际体感可能存在差异</div></section><section class="quick-card">${icon('camera')}<h3>上传一次，多端可见</h3><p>衣物图片保存在当前账号的私有衣橱中。换设备登录同一账号即可查看。</p>${addButton()}</section></aside></div>${legacyCount()?`<div class="legacy-banner">${icon('info')}检测到此浏览器有 ${legacyCount()} 件旧版上传衣物。不会自动上传。<button class="text-button" data-action="legacy">选择迁移到当前账号</button></div>`:''}<section class="wardrobe-preview"><div class="section-title"><h2>你的云端衣橱</h2><button class="text-button" data-nav="wardrobe">整理全部 ${state.garments.length} 件衣物</button></div><div class="closet-strip">${state.garments.slice(0,4).map(g=>`<button class="garment-mini" data-detail="${g.id}">${img(g.image,g.name,'loading="lazy"')}<span><strong>${esc(g.name)}</strong><small>${esc(g.category)} · ${esc(g.status)}</small></span></button>`).join('')}</div></section>`}
function garmentCard(g){return `<article class="garment-card"><button class="garment-image" data-detail="${g.id}" aria-label="查看${esc(g.name)}">${img(g.image,g.name,'loading="lazy"')}<span class="garment-category">${esc(g.category)} · ${esc(g.status)}</span></button><div class="garment-card-info"><h3>${esc(g.name)}</h3><p>${esc(g.color)} · ${warmthNames[g.warmth]} · ${esc(g.style)}</p><div class="garment-meta"><span class="cloud-tag">${icon('check')}已保存到云端</span><button class="text-button" data-detail="${g.id}">管理衣物</button></div></div></article>`}
function filtered(){return state.garments.filter(g=>(!state.wardrobeStatus||state.wardrobeStatus==='全部状态'||g.status===state.wardrobeStatus)&&(category==='全部'||g.category===category)&&`${g.name} ${g.color}`.toLowerCase().includes(search.toLowerCase())).map(garmentCard).join('')||empty('这里还没有衣物','试试其他分类或关键词，也可以上传新衣物。',addButton())}
function wardrobe(){return `${heading('你的衣橱，随账号同行。',`共 ${state.garments.length} / 100 件 · 云端读取于 ${timeLabel(state.lastSync)} · 换设备登录同一账号即可查看`,addButton())}<div class="toolbar"><div class="tabs" aria-label="衣物分类">${['全部','上装','下装','外套','鞋履','套装'].map(c=>`<button class="chip ${category===c?'active':''}" data-category="${c}" aria-pressed="${category===c}">${c}</button>`).join('')}</div><label class="search">${icon('search')}<input id="garment-search" type="search" value="${esc(search)}" placeholder="搜索名称、颜色" aria-label="搜索衣物"></label></div><div class="garment-grid" id="garment-grid">${filtered()}</div><div class="sync-footer"><span>衣物由账号隔离保存，图片不公开。</span><button class="text-button" data-action="reload">重新从云端读取</button></div>`}
function saved(){return `${heading('喜欢的搭配，留给下次出门。',`已收藏 ${state.favorites.length} 套 · 随账号同步`)}<div class="saved-grid">${state.favorites.map(f=>`<article class="saved-card panel"><div class="saved-collage">${f.items.map(item).filter(Boolean).map(g=>img(g.image,g.name)).join('')}</div><div class="saved-body"><h3>${esc(f.title)}</h3><p>${f.items.map(item).filter(Boolean).map(g=>esc(g.name)).join('、')}</p><button class="button secondary" data-delete-favorite="${f.id}">${icon('trash')}取消收藏</button></div></article>`).join('')||empty('收藏一套属于你的搭配','在今日穿搭中，收藏由已有衣物组成的方案。','<button class="button primary" data-nav="today">查看今日推荐</button>')}</div>`}
function fitting(){const g=item(selectedGarment)||state.garments[0];return `${heading('先搭好，再探索更多可能。','你的衣橱已接入云端，真人 AI 试衣仍在下一阶段。')}${notice('当前尚未接入 AI 试衣模型。这里仅预览你选择的真实衣物，不会生成或上传个人换装照片。')}<section class="panel fitting-preview"><div>${g?img(g.image,g.name):icon('hanger')}</div><div><h2>${g?esc(g.name):'先添加一件衣物'}</h2><p>${g?'衣物已安全保存到当前账号。可以先根据最新天气查看它与其他单品的组合。':'云端衣橱为空，上传衣物后即可在这里预览。'}</p><button class="button primary" data-nav="today">查看天气搭配</button><button class="button secondary" data-nav="wardrobe">选择其他衣物</button></div></section>`}
function importPage(){return `${heading('喜欢的新衣服，先留一点想象。','本阶段先完成真实天气、账号与云端衣橱。')}${notice('发现好衣支持读取公开商品链接、确认图片和属性后保存；需要登录或限制读取的页面可手动补充。你可以手动上传有权使用的衣物图片，识别并确认类别和厚薄后参与搭配。')}<section class="import-panel panel"><h2>从衣物图片开始</h2><p>上传平铺照或清晰商品图，填写准确属性。上传后可使用 AI 识别衣物属性，并在衣物详情中生成透明背景抠图；商品链接导入已提供，尺码判断尚未接入。</p>${addButton('上传衣物图片')}</section>`}
function openDialog(content,{labelledBy}={}){
  const dialog=$('#dialog');
  $('#dialog-content').innerHTML=`<div class="dialog-body">${content}</div>`;
  if(labelledBy)dialog.setAttribute('aria-labelledby',labelledBy);
  else dialog.removeAttribute?.('aria-labelledby');
  dialog.showModal();
}
function dialogHead(title){return `<div class="dialog-heading"><h2>${title}</h2><button class="icon-button" data-action="close" aria-label="关闭弹窗">${icon('close')}</button></div>`}
function uploadDialog(){openDialog(`${dialogHead('添加到我的云端衣橱')}<p>照片将上传并关联到当前账号，换设备可查看。只上传你有权使用的图片。</p><form id="garment-form"><label for="garment-file">衣物照片</label><div class="upload-area">${icon('camera')}<input type="file" id="garment-file" accept="image/jpeg,image/png,image/webp" required><p>JPG、PNG、WebP · 最大 2MB</p><img class="upload-preview" id="upload-preview" alt="衣物预览" hidden></div><label for="garment-name">衣物名称</label><input class="input" id="garment-name" maxlength="40" required placeholder="例如：蓝色牛仔外套"><div class="form-columns"><div><label for="garment-category">分类</label><select class="input" id="garment-category">${options(['上装','下装','外套','鞋履','套装'],'上装')}</select></div><div><label for="garment-color">颜色</label><input class="input" id="garment-color" maxlength="15" required placeholder="例如：浅蓝"></div></div><div class="form-columns"><div><label for="garment-warmth">厚薄</label><select class="input" id="garment-warmth">${Object.entries(warmthNames).map(([v,l])=>`<option value="${v}" ${v==='2'?'selected':''}>${l}</option>`).join('')}</select></div><div><label for="garment-style">风格</label><select class="input" id="garment-style">${options(['百搭','简约自然','活力休闲','经典质感'],'百搭')}</select></div></div><p class="field-help">厚薄与风格会影响天气搭配，请按真实衣物填写。</p><div class="error" id="form-error" role="alert"></div><div class="upload-progress" hidden><progress max="100" aria-label="照片上传进度"></progress><p role="status"></p></div><button type="submit" class="button primary block">上传并保存到云端</button></form>`)}
function detail(id){const g=item(id);if(!g)return;openDialog(`${dialogHead(esc(g.name))}${img(g.image,g.name,'class="dialog-photo"')}<dl class="details-dl"><dt>类别</dt><dd>${esc(g.category)}</dd><dt>厚薄</dt><dd>${warmthNames[g.warmth]}</dd><dt>颜色</dt><dd>${esc(g.color)}</dd><dt>保存位置</dt><dd>当前账号的私有云端衣橱</dd></dl><label for="garment-status">衣物状态</label><select class="input" id="garment-status" data-id="${g.id}">${options(['可穿','待洗','收纳','待购'],g.status)}</select><p class="field-help">待洗、收纳和待购衣物不会参与推荐。</p><div class="dialog-actions"><button class="button primary" data-preview="${g.id}">用照片试穿</button><button class="button secondary danger" data-confirm-delete="${g.id}">${icon('trash')}删除衣物</button></div>`)}
function preferences(){const p=state.user;openDialog(`${dialogHead('你的穿搭档案')}${account.guestMode?'<p>衣橱与此浏览器关联。更换浏览器或清除站点数据后会打开新的衣橱。</p>':`<p>登录方式 · ${p.loginMethod==='chatgpt'?'ChatGPT':accountLabels[p.loginMethod]||'验证码'}</p>`}<form id="profile-form"><label for="profile-name">昵称</label><input id="profile-name" class="input" maxlength="60" value="${esc(p.displayName)}" required><label for="pref-city">常用城市</label><select class="input" id="pref-city">${cityOptions()}</select><label for="pref-style">风格偏好</label><select class="input" id="pref-style">${options(['简约自然','活力休闲','经典质感'],state.style)}</select><label for="pref-sensitivity">冷热偏好</label><select class="input" id="pref-sensitivity"><option value="-1" ${p.sensitivity===-1?'selected':''}>比较怕冷</option><option value="0" ${p.sensitivity===0?'selected':''}>一般</option><option value="1" ${p.sensitivity===1?'selected':''}>比较怕热</option></select><div class="error" id="form-error" role="alert"></div><button class="button primary block" type="submit">${account.guestMode?'保存档案':'保存到账号'}</button></form>${accountProfileControls(p)}`)}
async function readImage(file){if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('请选择 JPG、PNG 或 WebP 图片。');if(file.size>2*1024*1024)throw new Error('图片超过 2MB，请选择较小的图片。');const url=URL.createObjectURL(file);return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{if(image.width*image.height>40000000){URL.revokeObjectURL(url);reject(new Error('图片像素过大，请先缩小图片。'));return}resolve(url)};image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('图片无法解码，请换一张图片。'))};image.src=url})}
async function loadCloud(){const [g,f]=await Promise.all([api('/api/garments'),api('/api/favorites')]);state.garments=g.garments;state.favorites=f.favorites;state.lastSync=new Date().toISOString();localOffline?.save(state,'wardrobe')}
async function refreshRecommendations(){
  const version=++requestVersion;
  const planParams={city:state.city,day:state.planDay};
  state.recommending=true;
  state.weatherError='';
  if(route==='today')render();
  try{
    const params=new URLSearchParams({...planParams,scene:state.scene,style:state.style});
    if(state.planSelection)params.set('event',state.planSelection);
    const result=await api('/api/recommendations?'+params);
    if(version!==requestVersion)return;
    state.weather=result.weather;
    localOffline?.save(state,'weather');
    state.outfits=result.outfits;
    state.outfit=0;
    state.plan=result.plan;
  }catch(error){
    if(version!==requestVersion)return;
    state.weather=state.weather?.city===state.city?{...state.weather,stale:true}:null;
    state.outfits=[];
    state.weatherError=error.message;
    try{
      const plan=await api('/api/schedule?'+new URLSearchParams(planParams));
      if(version===requestVersion)state.plan=plan;
    }catch{if(version===requestVersion)state.plan=null}
  }finally{
    if(version===requestVersion){state.recommending=false;if(route==='today')render()}
  }
}
async function saveProfile(values){
  const {displayName,sensitivity}=state.user;
  const result=await api('/api/profile',{method:'POST',body:JSON.stringify({displayName,sensitivity,city:state.city,style:state.style,...values})});
  const changedCity=result.user.city!==state.city;
  state.user=result.user;
  state.city=result.user.city;
  state.style=result.user.style;
  if(changedCity){state.weather=null;state.outfits=[];state.plan=null;state.planDay='today';state.planSelection=''}
  return result;
}
async function boot(){
  if(state.loading&&state.offline)return;
  const reconnecting=state.offline;
  state.loading=true;
  state.error='';
  if(!reconnecting)render();
  const retry=$('[data-action="reload"]');
  if(reconnecting&&retry){retry.disabled=true;retry.textContent='正在连接…'}
  const status=loadAccountStatus();
  try{
    let me;
    try{me=await api('/api/me')}catch(error){
      await status;
      if(error.status!==401||!account.guestMode)throw error;
      const openGuest=async()=>{
        await api('/api/auth/guest',{method:'POST',signal:AbortSignal.timeout(12000)});
        return api('/api/me');
      };
      me=await (navigator.locks?navigator.locks.request('weatherfit-guest',openGuest):openGuest());
    }
    await status;
    await localOffline?.verify(me.user);
    if(state.user?.id!==me.user.id){state.garments=[];state.favorites=[];state.weather=null;state.lastSync=null}
    state.user=me.user;state.cities=me.cities;state.city=me.user.city;state.style=me.user.style;
    if(!me.user.created)await saveProfile({});
    await loadCloud();
    state.loading=false;
    state.offline=false;
    document.body.removeAttribute?.('data-offline');
    render();
    await refreshRecommendations();
  }catch(error){
    state.loading=false;
    if(error.status===401){
      await status;
      await localOffline?.clear();
      state.user=null;state.weather=null;state.garments=[];state.lastSync=null;
    }
    const snapshot=unavailable(error)?await localOffline?.read():null;
    state.offline=Boolean(snapshot);
    document.body.toggleAttribute?.('data-offline',state.offline);
    if(snapshot){
      state.user=snapshot.user;state.cities=snapshot.cities;state.city=snapshot.user.city;
      state.weather=snapshot.weather?.city===snapshot.user.city&&Date.now()-snapshot.weatherAt<86400000?snapshot.weather:null;
      state.garments=snapshot.garments||[];state.lastSync=snapshot.wardrobeAt||null;
      state.outfits=[];state.plan=null;
    }
    state.error=error.status===401&&!account.guestMode?'':error.message;
    render();
  }
}
function sendGarment(data,key,onProgress){
  return new Promise((resolve,reject)=>{
    const request=new XMLHttpRequest();
    request.open('POST','/api/garments');
    request.timeout=90000;
    request.setRequestHeader('X-WeatherFit-Upload',key);
    request.upload.addEventListener('progress',event=>onProgress(event.lengthComputable?event.loaded/event.total:null));
    request.upload.addEventListener('load',()=>onProgress(1));
    request.addEventListener('load',()=>{
      let body;
      try{body=JSON.parse(request.responseText)}catch{}
      if(request.status>=200&&request.status<300&&body?.garment)resolve(body.garment);
      else{
        if(request.status===401)localOffline?.clear();
        reject(new Error(body?.error||'未能确认云端是否已保存，请重试。'));
      }
    });
    for(const event of ['error','timeout','abort'])request.addEventListener(event,()=>reject(connectionError()));
    request.send(data);
  });
}
async function submitGarment(form,button){
  const file=$('#garment-file').files[0];
  const preview=await readImage(file);
  URL.revokeObjectURL(preview);
  const fields={
    name:$('#garment-name').value.trim(),category:$('#garment-category').value,
    color:$('#garment-color').value.trim(),warmth:$('#garment-warmth').value,style:$('#garment-style').value
  };
  form.uploadAttempt ??= {file, fields:JSON.stringify(fields), key:crypto.randomUUID()};
  if(form.uploadAttempt.file!==file||form.uploadAttempt.fields!==JSON.stringify(fields)){
    form.uploadAttempt={file,fields:JSON.stringify(fields),key:crypto.randomUUID()};
  }
  const data=new FormData();
  data.set('image',file);
  for(const [name,value] of Object.entries(fields))data.set(name,value);
  const progress=form.querySelector('.upload-progress');
  const bar=progress.querySelector('progress');
  const label=progress.querySelector('p');
  const inputs=[...form.querySelectorAll('input,select')];
  const close=$('#dialog').querySelector('[data-action="close"]');
  progress.hidden=false;
  inputs.forEach(input=>{input.disabled=true});
  if(close)close.disabled=true;
  function update(fraction){
    if(fraction===null||fraction===1)bar.removeAttribute('value');
    else bar.value=Math.floor(fraction*100);
    const next=fraction===1?'正在确认云端保存…':fraction===null?'正在上传照片…':`正在上传照片 ${Math.floor(fraction*20)*5}%`;
    if(label.textContent!==next)label.textContent=next;
  }
  update(null);
  try{
    const garment=await sendGarment(data,form.uploadAttempt.key,update);
    state.garments=[garment,...state.garments.filter(g=>g.id!==garment.id)];
    state.lastSync=new Date().toISOString();
    localOffline?.save(state,'wardrobe');
    category='全部';search='';
    $('#dialog').close();
    navigate('wardrobe');
    toast('衣物已保存到云端，同账号其他设备可见。');
  }catch(error){
    button.textContent='重试上传';
    throw new Error(error.message+' 照片和表单已保留。');
  }finally{
    progress.hidden=true;
    inputs.forEach(input=>{input.disabled=false});
    if(close)close.disabled=false;
  }
}
function legacyItems(){try{const old=JSON.parse(localStorage.getItem('weatherfit-v1')||'null');const migrated=JSON.parse(localStorage.getItem('weatherfit-migrated-'+state.user.id)||'[]');return (old?.garments||[]).filter(g=>g.custom&&typeof g.image==='string'&&g.image.startsWith('data:image/')&&!migrated.includes(g.id))}catch{return []}}
function legacyCount(){return state.user?legacyItems().length:0}
async function migrateLegacy(){const rows=legacyItems();openDialog(`${dialogHead('迁移旧版衣物')}<p>将此浏览器中的 ${rows.length} 件旧版上传衣物复制到当前账号。旧版人物照片不会上传。原本地记录保留，迁移后的厚薄默认为“适中”。</p><div class="error" id="migration-error" role="alert"></div><button class="button primary block" data-action="confirm-migration">确认上传到当前账号</button>`)}
function navigate(page){location.hash=page;if(route===page)render()}
function routeChanged(){const wanted=location.hash.slice(1).split('/')[0];if(wanted==='main'){document.getElementById('main').focus();return}route=['modeling','fit','profile'].includes(wanted)||navItems.some(n=>n[0]===wanted)?wanted:'today';render();window.scrollTo({top:0,behavior:'instant'})}
document.addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;const d=button.dataset;action(async()=>{if(state.offline&&!['reload','clear-offline'].includes(d.action))return;if(d.action==='clear-offline'){await localOffline?.clear();state.offline=false;state.user=null;state.garments=[];state.weather=null;state.lastSync=null;document.body.removeAttribute?.('data-offline');render();return}if(d.nav){navigate(d.nav);return}if(d.category){category=d.category;render();return}if(d.detail){detail(d.detail);return}if(d.preview){if(item(d.preview)?.status!=='可穿'){toast('请先将这件衣物设为可穿，再进行照片试衣。');return}selectedGarment=d.preview;if(typeof studio!=='undefined')studio.selected=[d.preview];$('#dialog').close();navigate('fitting');return}if(d.saveCurrent!==undefined){const o=current();if(!o)return;const favorite=matchingFavorite(o);button.disabled=true;await api(favorite?`/api/favorites/${favorite.id}`:'/api/favorites',{method:favorite?'DELETE':'POST',body:favorite?undefined:JSON.stringify({title:o.title,items:o.items})});await loadCloud();render();toast(favorite?'已取消收藏。':'搭配已收藏。');return}if(d.deleteFavorite){button.disabled=true;await api('/api/favorites/'+d.deleteFavorite,{method:'DELETE'});await loadCloud();render();return}if(d.confirmDelete){const g=item(d.confirmDelete);openDialog(`${dialogHead('删除这件衣物？')}<p>「${esc(g.name)}」及其云端图片会删除，包含它的收藏也会移除。此操作不可恢复。</p><div class="error" id="form-error" role="alert"></div><div class="dialog-actions"><button class="button secondary" data-action="close">保留衣物</button><button class="button primary" data-delete="${g.id}">确认删除</button></div>`);return}if(d.delete){button.disabled=true;try{await api('/api/garments/'+d.delete,{method:'DELETE'});await loadCloud();$('#dialog').close();render();await refreshRecommendations();toast('云端衣物与图片已删除。')}catch(error){$('#form-error').textContent=error.message;button.disabled=false}return}switch(d.action){case'add':uploadDialog();break;case'close':$('#dialog').close();break;case'preferences':if(state.user)preferences();else $('#account-contact')?.focus();break;case'reload':await boot();break;case'refresh':await refreshRecommendations();break;case'next':state.outfit=(state.outfit+1)%Math.max(1,state.outfits.length);render();break;case'legacy':await migrateLegacy();break;case'confirm-migration':{button.disabled=true;try{const rows=legacyItems();for(const [i,g] of rows.entries()){button.textContent=`正在迁移 ${i+1} / ${rows.length}`;const match=g.image.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);if(!match)throw new Error('旧版图片格式异常，请手动添加。');const bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));const form=new FormData();form.set('image',new Blob([bytes],{type:match[1]}),'legacy-image');form.set('name',g.name);form.set('category',g.category);form.set('color',g.color);form.set('warmth','2');form.set('style','百搭');await api('/api/garments',{method:'POST',body:form});const key='weatherfit-migrated-'+state.user.id;try{const previous=JSON.parse(localStorage.getItem(key)||'[]');localStorage.setItem(key,JSON.stringify([...previous,g.id]))}catch{throw new Error('该件已上传，但本地迁移进度无法保存。请停止批量迁移并在云端核对，避免重复。')}}await loadCloud();$('#dialog').close();await refreshRecommendations();toast('旧版衣物已复制到当前账号。')}catch(error){$('#migration-error').textContent=error.message;button.disabled=false;button.textContent='继续迁移未完成的衣物'}break}case'about':openDialog(`${dialogHead('衣境 · 第一版')}<p>天气来自 Open-Meteo 或 MET Norway，页面标注实际来源。当前天气为模型估算；供应商未提供体感温度时不虚构该数值。</p><p>${account.guestMode?'衣物、收藏与偏好和此浏览器关联，图片仅在自己的衣橱中可见。':'衣物、收藏和偏好按衣境账号保存在云端，图片通过账号校验后读取。'}</p><p>今日穿搭使用天气规则。AI 搭配顾问、衣物识别与抠图、照片试衣需配置 OpenAI 服务后按需调用；页面显示实际配置状态。发现好衣支持读取公开商品链接、确认图片和属性后保存；需要登录或限制读取的页面可手动补充。</p><p><a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">天气来源：Open-Meteo · CC BY 4.0</a> / <a href="https://api.met.no/doc/TermsOfService" target="_blank" rel="noopener noreferrer">MET Norway · CC BY 4.0</a></p>`);break}})});
document.addEventListener('change',event=>action(async()=>{const el=event.target;if(['style-select','scene-select'].includes(el.id)){if(el.id==='style-select')state.style=el.value;if(el.id==='scene-select')state.scene=el.value;await refreshRecommendations();if(el.id!=='scene-select')await saveProfile({});return}if(el.id==='garment-file'){const preview=$('#upload-preview');if(preview?.src.startsWith('blob:'))URL.revokeObjectURL(preview.src);try{const url=await readImage(el.files[0]);preview.src=url;preview.hidden=false;$('#form-error').textContent=''}catch(error){el.value='';preview.hidden=true;$('#form-error').textContent=error.message}}if(el.id==='garment-status'){el.disabled=true;try{await api('/api/garments/'+el.dataset.id,{method:'PATCH',body:JSON.stringify({status:el.value})});await loadCloud();$('#dialog').close();await refreshRecommendations();toast('衣物状态已保存。')}finally{el.disabled=false}}}));
document.addEventListener('input',event=>{if(event.target.id==='garment-search'){search=event.target.value;$('#garment-grid').innerHTML=filtered()}});
document.addEventListener('submit',event=>{const form=event.target;if(['weather-location-form','weather-event-form','account-form','packing-form'].includes(form.id))return;event.preventDefault();action(async()=>{const button=form.querySelector('[type=submit]');if(!button||button.disabled)return;button.disabled=true;const previous=button.textContent;button.textContent='正在保存到云端…';try{if(form.id==='garment-form')await submitGarment(form,button);if(form.id==='profile-form'){await saveProfile({displayName:$('#profile-name').value.trim(),city:$('#pref-city').value,style:$('#pref-style').value,sensitivity:Number($('#pref-sensitivity').value)});$('#dialog').close();await refreshRecommendations();toast('档案已保存。')}}catch(error){const field=$('#form-error');if(field)field.textContent=error.message;else toast(error.message)}finally{button.disabled=false;if(button.textContent!=='重试上传')button.textContent=previous}})});
$('#dialog').addEventListener('close',()=>{const image=$('#upload-preview');if(image?.src.startsWith('blob:'))URL.revokeObjectURL(image.src)});
function garmentUploading(){return Boolean($('#garment-form .upload-progress:not([hidden])'))}
$('#dialog').addEventListener('cancel',event=>{if(garmentUploading())event.preventDefault()});
$('#dialog').addEventListener('click',event=>{if(event.target===$('#dialog')&&!garmentUploading()){const r=$('#dialog').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$('#dialog').close()}});
$('#note-icon').innerHTML=icon('hanger');$('#profile-icon').innerHTML=icon('chevron');$('#about-icon').innerHTML=icon('info');window.addEventListener('hashchange',routeChanged);
window.addEventListener('online',()=>{if(state.offline&&!state.loading)boot()});
window.addEventListener('offline',()=>{if(state.user&&!state.loading&&!$('#garment-form')?.isConnected)boot()});
window.addEventListener('storage',event=>{if(state.offline&&event.key===localOffline?.storageKey&&event.newValue!==state.user?.id){
  state.offline=false;state.user=null;state.garments=[];state.weather=null;state.lastSync=null;
  document.body.removeAttribute?.('data-offline');render();
}});document.addEventListener('DOMContentLoaded',()=>{routeChanged();boot()},{once:true});

setInterval(()=>{if(state.user&&!state.offline&&!state.loading&&document.visibilityState==='visible')refreshRecommendations();},600000);
document.addEventListener('visibilitychange',()=>{if(state.user&&!state.offline&&document.visibilityState==='visible'&&Date.now()-Date.parse(state.lastSync||0)>60000)action(async()=>{await loadCloud();await refreshRecommendations()})});
