'use strict';

const weatherPlanScenes=['日常通勤','校园日常','周末出游','正式会面','户外运动','休闲聚会'];
const weatherPlanSettings=['室内','户外','室内外都有'];

function weatherLocation(){
  return state.user?.location||state.cities.find(c=>c.id===state.city);
}

function weatherLocationButton(){
  return `<button type="button" class="weather-location-button" data-weather-action="locations"
    aria-label="搜索或更换天气地点，当前 ${esc(weatherLocation()?.name||'未选择')}">
    ${icon('pin')}<span>${esc(weatherLocation()?.name||'选择地点')}</span>${icon('chevron')}
  </button>`;
}

function weatherLocationResults(locations){
  return `<ul class="weather-location-results">${locations.map(location=>`<li>
    <button type="button" data-weather-city="${esc(location.id)}">
      <span><strong>${esc(location.name)}</strong>${location.region?`<small>${esc(location.region)}</small>`:''}</span>
      ${location.id===state.city?`<small class="weather-location-current">当前地点</small>`:'<span>选择</span>'}
    </button></li>`).join('')}</ul>`;
}

function weatherLocationDialog(){
  const current=weatherLocation();
  const initial=current?[current,...state.cities.filter(c=>c.id!==current.id)].slice(0,8):state.cities.slice(0,8);
  openDialog(`${dialogHead('天气地点')}
    <form id="weather-location-form" class="weather-location-search">
      <label for="weather-location-query">搜索城市或地区</label>
      <div class="weather-location-input">
        <input class="input" id="weather-location-query" name="query" type="search" placeholder="如 苏州、喀什、朝阳" minlength="2" maxlength="80" required autofocus>
        <button class="button primary" type="submit">搜索</button>
      </div>
    </form>
    <p class="field-help" id="weather-location-status" role="status">选择后保存为账号的常用天气地点。也可用拼音搜索。</p>
    <div id="weather-location-results">${weatherLocationResults(initial)}</div>`);
}

async function weatherSearch(form){
  const status=$('#weather-location-status'),output=$('#weather-location-results');
  const button=form.querySelector('[type=submit]');
  button.disabled=true;
  status.textContent='正在搜索地点…';
  output.innerHTML='';
  try{
    const result=await api('/api/locations/search?'+new URLSearchParams({q:form.elements.query.value.trim()}));
    status.textContent=result.locations.length?(result.partial?'全国地点搜索暂不可用，以下是匹配的常用城市。':'请选择与所在地相符的城市或地区。'):'没有找到地点。试试省市名或拼音。';
    output.innerHTML=weatherLocationResults(result.locations);
  }catch(error){status.textContent=error.message}
  finally{button.disabled=false}
}

function selectedWeatherEvent(){
  return state.plan?.events.find(event=>event.id===state.plan.activeEventId);
}

function weatherPlanPanel(){
  const plan=state.plan,event=selectedWeatherEvent();
  const dateContext=plan?`${esc(plan.date)} · ${esc(weatherLocation()?.name||'所选地点')}当地时间`:'按所选地点的当地时间安排';
  return `<section class="weather-plan panel" aria-labelledby="weather-plan-title">
    <div class="weather-plan-header">
      <div><h2 id="weather-plan-title">日程穿搭</h2><p>${dateContext}</p></div>
      <div class="weather-plan-controls">
        <div class="weather-plan-days" role="group" aria-label="日程日期">
          <button type="button" data-weather-day="today" aria-pressed="${state.planDay==='today'}">今天</button>
          <button type="button" data-weather-day="tomorrow" aria-pressed="${state.planDay==='tomorrow'}">明天</button>
        </div>
        <button type="button" class="button secondary" data-weather-action="add-event" ${!plan?'disabled':''}>添加日程</button>
      </div>
    </div>
    ${plan?.dates?.length>2?`<label class="weather-plan-more">其他日期<select class="input" id="weather-more-date">
      <option value="" ${plan.dates.slice(2).includes(state.planDay)?'':'selected'} disabled>选择日期</option>
      ${plan.dates.slice(2).map(date=>`<option value="${date}" ${date===state.planDay?'selected':''}>${date.slice(5)}</option>`).join('')}
    </select></label>`:''}
    ${plan?.events.length?`<ol class="weather-plan-events">${plan.events.map(row=>weatherPlanRow(row,event?.id===row.id)).join('')}</ol>`:
      `<p class="weather-plan-empty" role="status">${!plan&&state.recommending?'正在读取日程…':!plan?'日程暂未加载，请刷新后重试。':'还没有日程。加一项通勤、见面或户外活动，查看该时段怎么穿。'}</p>`}
    ${event?`<div class="weather-plan-selection"><span>衣橱搭配依据「${esc(event.title)}」</span><button type="button" class="text-button" data-weather-event="none">按当前天气推荐</button></div>`:''}
    ${packingPanel(plan)}
  </section>`;
}

function weatherPlanRow(row,selected){
  const forecast=row.forecast;
  const temperatures=forecast?[...new Set([Math.round(forecast.low),Math.round(forecast.high)])].join('–'):'';
  const summary=forecast?`${temperatures}℃${forecast.rain?' · 有降水预报':''}${forecast.stale?' · 缓存预报':''}`:'该时段的预报暂不可用';
  return `<li class="weather-plan-row ${selected?'weather-plan-row-selected':''}">
    <div class="weather-plan-clock">${esc(row.start)}–${esc(row.end)}</div>
    <div class="weather-plan-content"><h3>${esc(row.title)}</h3><p>${esc(row.scene)} · ${esc(row.setting)} · ${summary}</p>
      ${selected&&forecast?`<p class="weather-plan-tip">${forecast.tips.map(esc).join('')}</p>`:''}</div>
    <div class="weather-plan-actions">
      <button type="button" class="text-button" data-weather-event="${row.id}" aria-pressed="${selected}">${selected?'推荐中':'按此推荐'}</button>
      <button type="button" class="text-button" data-weather-edit="${row.id}" aria-label="编辑 ${esc(row.title)}">编辑</button>
    </div>
  </li>`;
}

function weatherPlanDialog(event){
  const plan=state.plan;
  if(!plan)return;
  openDialog(`${dialogHead(event?'编辑日程':'添加日程')}
    <p class="field-help">${esc(plan.date)} · ${esc(weatherLocation()?.name||'所选地点')}当地时间</p>
    <form id="weather-event-form" class="weather-event-form" data-event-id="${event?.id||''}" data-city="${esc(state.city)}" data-day="${state.planDay}" data-date="${esc(plan.date)}">
      <label for="weather-event-title">日程名称</label><input id="weather-event-title" class="input" name="title" maxlength="32" placeholder="如 下午客户会面" value="${esc(event?.title||'')}" required autofocus>
      <div class="form-columns">
        <div><label for="weather-event-start">开始</label><input id="weather-event-start" class="input" name="start" type="time" value="${event?.start||'09:00'}" required></div>
        <div><label for="weather-event-end">结束</label><input id="weather-event-end" class="input" name="end" type="time" value="${event?.end||'10:00'}" required></div>
        <div><label for="weather-event-scene">场景</label><select id="weather-event-scene" class="input" name="scene">${options(weatherPlanScenes,event?.scene||state.scene)}</select></div>
        <div><label for="weather-event-setting">环境</label><select id="weather-event-setting" class="input" name="setting">${options(weatherPlanSettings,event?.setting||'室内外都有')}</select></div>
      </div>
      <p class="error" id="weather-event-error" role="alert"></p>
      <div class="dialog-actions">${event?`<button type="button" class="text-button danger" data-weather-remove="${event.id}">删除日程</button>`:''}
        <button type="submit" class="button primary">保存日程</button>
      </div>
    </form>`);
}

async function submitWeatherEvent(form){
  const {eventId,city,day,date}=form.dataset;
  const button=form.querySelector('[type=submit]');
  button.disabled=true;
  try{
    const saved=await api('/api/schedule'+(eventId?'/'+eventId:''),{method:eventId?'PUT':'POST',body:JSON.stringify({
      ...Object.fromEntries(new FormData(form)),city,day,date
    })});
    $('#dialog').close();
    state.planSelection=saved.id;
    await refreshRecommendations();
    toast('已保存日程。');
  }catch(error){const status=form.querySelector('#weather-event-error');status.textContent=error.message}
  finally{button.disabled=false}
}

function weatherDeleteDialog(event){
  openDialog(`${dialogHead('删除这项日程？')}<p>「${esc(event.title)}」会从当日安排中移除。</p>
    <div class="dialog-actions"><button type="button" class="button secondary" data-weather-edit="${event.id}">返回编辑</button>
      <button class="button primary" type="button" data-weather-confirm-remove="${event.id}">确认删除</button></div>`);
}

async function changeWeatherCity(button){
  const city=button.dataset.weatherCity;
  if(city===state.city){$('#dialog').close();return}
  const results=$('#weather-location-results');
  results.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
    await saveProfile({city});
    $('#dialog').close();
    await refreshRecommendations();
    toast('已保存天气地点。');
  }finally{results.querySelectorAll('button').forEach(b=>b.disabled=false)}
}

document.addEventListener('submit',event=>{
  const form=event.target;
  if(!['weather-location-form','weather-event-form'].includes(form.id))return;
  event.preventDefault();
  action(()=>form.id==='weather-location-form'?weatherSearch(form):submitWeatherEvent(form));
});

function chooseWeatherDay(day){
  if(!day||day===state.planDay)return;
  state.planDay=day;state.planSelection='';state.plan=null;state.outfits=[];
  action(refreshRecommendations);
}

document.addEventListener('change',event=>{
  if(event.target.id==='weather-more-date')chooseWeatherDay(event.target.value);
});

document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button)return;
  const d=button.dataset;
  if(d.weatherAction==='locations'){weatherLocationDialog();return}
  if(d.weatherAction==='add-event'){weatherPlanDialog();return}
  if(d.weatherCity){action(()=>changeWeatherCity(button));return}
  if(d.weatherDay){chooseWeatherDay(d.weatherDay);return}
  if(d.weatherEvent&&d.weatherEvent!==state.planSelection){
    state.planSelection=d.weatherEvent;state.outfits=[];
    action(refreshRecommendations);
    return;
  }
  const id=d.weatherEdit||d.weatherRemove;
  if(id){
    const row=state.plan?.events.find(event=>event.id===id);
    if(row){if(d.weatherEdit)weatherPlanDialog(row);else weatherDeleteDialog(row)}
    return;
  }
  if(d.weatherConfirmRemove)action(async()=>{
    button.disabled=true;
    try{
      await api('/api/schedule/'+d.weatherConfirmRemove,{method:'DELETE'});
      if(state.planSelection===d.weatherConfirmRemove)state.planSelection='';
      $('#dialog').close();
      await refreshRecommendations();
      toast('已删除日程。');
    }finally{button.disabled=false}
  });
});
