export const PLAN_SCENES=['日常通勤','校园日常','周末出游','正式会面','户外运动','休闲聚会'];
export const PLAN_DAYS=7;
const PLAN_SETTINGS=['室内','户外','室内外都有'];
const planTime=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const cityIdFormat=/^geo-[1-9]\d{0,11}$/;
const scheduleIdFormat=/^[a-f0-9-]{36}$/;
export class PlanningError extends Error {
  constructor(status,message,code='PLANNING_ERROR'){super(message);this.status=status;this.code=code}
}

export function localWeatherTime(value,timezone){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value));
  const p=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export async function findWeatherCity(db,id,presets){
  const preset=presets.find(city=>city.id===id);
  if(preset)return {...preset,region:'中国',timezone:'Asia/Shanghai'};
  if(typeof id==='string'&&cityIdFormat.test(id)){
    const row=await db.prepare('SELECT id,name,region,latitude,longitude,timezone FROM weather_locations WHERE id=?').bind(id).first();
    if(row)return row;
  }
  throw new PlanningError(400,'请先搜索并选择一个有效的天气地点。','UNKNOWN_WEATHER_CITY');
}

function providerCity(item){
  if(!item||!Number.isSafeInteger(item.id)||!cityIdFormat.test('geo-'+item.id)||typeof item.name!=='string'||!item.name.trim()||
     !Number.isFinite(item.latitude)||Math.abs(item.latitude)>90||!Number.isFinite(item.longitude)||Math.abs(item.longitude)>180||
     typeof item.timezone!=='string'||item.timezone.length>80)return null;
  try{new Intl.DateTimeFormat('zh-CN',{timeZone:item.timezone})}catch{return null}
  const name=item.name.trim().slice(0,100);
  const region=[...new Set([item.admin2,item.admin1,item.country].filter(x=>typeof x==='string'&&x.trim()&&x.trim()!==name).map(x=>x.trim()))].slice(0,3).join(' · ').slice(0,160);
  return {id:'geo-'+item.id,name,region,latitude:item.latitude,longitude:item.longitude,timezone:item.timezone};
}

export async function searchWeatherCities(db,query,presets,fetcher,agent){
  const raw=query?.trim();
  if(!raw||raw.length<2||raw.length>80)throw new PlanningError(400,'请输入 2–80 个字符的地名或拼音。');
  const short=raw.replace(/(?<=[\p{Script=Han}]{2})市(?=$|[,，])/u,'').replaceAll('，',',');
  const native=presets.filter(c=>c.name===short||c.id===short.toLowerCase()).map(c=>({...c,region:'中国',timezone:'Asia/Shanghai'}));
  const url=new URL('https://geocoding-api.open-meteo.com/v1/search');
  // Chinese names frequently include the administrative 市 suffix in user input.
  url.search=new URLSearchParams({name:short,count:'12',language:'zh',format:'json'}).toString();
  let items;
  try{
    const response=await fetcher(url.href,{headers:{Accept:'application/json','User-Agent':agent},signal:AbortSignal.timeout(7000)});
    if(!response.ok)throw new Error('Geocoding response not OK');
    const data=await response.json();
    if(!data||typeof data!=='object'||data.results!==undefined&&!Array.isArray(data.results))throw new Error('Invalid geocoding results');
    items=(data.results||[]).slice(0,12).map(providerCity).filter(Boolean);
  }catch{
    if(native.length)return {locations:native,partial:true};
    throw new PlanningError(502,'地点搜索暂时不可用，请稍后重试。','CITY_SEARCH_UNAVAILABLE');
  }
  const locations=new Map();
  for(const c of items){
    const duplicate=presets.find(p=>p.name===c.name&&Math.abs(p.latitude-c.latitude)<0.1&&Math.abs(p.longitude-c.longitude)<0.1);
    const place=duplicate?{...c,id:duplicate.id,name:duplicate.name}:c;
    locations.set(place.id,place);
  }
  for(const c of native)if(!locations.has(c.id))locations.set(c.id,c);
  const custom=[...locations.values()].filter(c=>c.id.startsWith('geo-'));
  if(custom.length)await db.batch(custom.map(c=>db.prepare(`INSERT INTO weather_locations(id,name,region,latitude,longitude,timezone)
    VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`).bind(c.id,c.name,c.region,c.latitude,c.longitude,c.timezone)));
  return {locations:[...locations.values()]};
}

function scheduleDates(now){
  const start=Date.parse(now.slice(0,10)+'T00:00:00Z');
  return Array.from({length:PLAN_DAYS},(_,index)=>new Date(start+index*86400000).toISOString().slice(0,10));
}

function scheduleDay(value,city){
  const now=localWeatherTime(Date.now(),city.timezone),dates=scheduleDates(now);
  const date=!value||value==='today'?dates[0]:value==='tomorrow'?dates[1]:value;
  if(!dates.includes(date))throw new PlanningError(400,'请选择当地未来 7 天内的日期。');
  const today=date===dates[0];
  return {date,dates,now:today?now.slice(11):'00:00',today};
}

function publicEvent(row){
  return {id:row.id,title:row.title,start:row.start_time,end:row.end_time,scene:row.scene,setting:row.setting};
}

export async function loadWeatherSchedule(db,userId,city,day){
  const period=scheduleDay(day,city);
  const {results}=await db.prepare('SELECT * FROM weather_schedule WHERE user_id=? AND city=? AND date=? ORDER BY start_time,end_time,id')
    .bind(userId,city.id,period.date).all();
  return {...period,city:city.id,timezone:city.timezone,events:(results||[]).map(publicEvent)};
}

export async function loadPackingSchedule(db,userId,city,start,end){
  const dates=scheduleDates(localWeatherTime(Date.now(),city.timezone));
  if(!dates.includes(start)||!dates.includes(end)||end<start)throw new PlanningError(400,'请选择未来 7 天内的有效起止日期。');
  const {results}=await db.prepare('SELECT * FROM weather_schedule WHERE user_id=? AND city=? AND date BETWEEN ? AND ? ORDER BY date,start_time,end_time,id')
    .bind(userId,city.id,start,end).all();
  return dates.filter(date=>date>=start&&date<=end).map(date=>({date,events:(results||[]).filter(row=>row.date===date).map(publicEvent)}));
}

export async function saveWeatherEvent(db,userId,city,input,id){
  if(!input||typeof input!=='object')throw new PlanningError(400,'请填写日程。');
  const expected=scheduleDay(input.day,city).date;
  if(input.date!==expected)throw new PlanningError(409,'当地日期已改变，请刷新日程后重试。','SCHEDULE_DAY_CHANGED');
  const {title,start,end,scene,setting}=input;
  if(typeof title!=='string'||!title.trim()||title.trim().length>32)throw new PlanningError(400,'日程名称最多 32 个字。');
  if(typeof start!=='string'||typeof end!=='string'||!planTime.test(start)||!planTime.test(end)||end<=start)throw new PlanningError(400,'结束时间必须晚于开始时间，同一项日程须在当天结束。');
  if(!PLAN_SCENES.includes(scene)||!PLAN_SETTINGS.includes(setting))throw new PlanningError(400,'请核对日程场景与环境。');
  if(id){
    const changed=await db.prepare('UPDATE weather_schedule SET title=?,start_time=?,end_time=?,scene=?,setting=? WHERE id=? AND user_id=? AND city=? AND date=?')
      .bind(title.trim(),start,end,scene,setting,id,userId,city.id,expected).run();
    if(!changed.meta.changes)throw new PlanningError(404,'日程不存在或已被删除。');
    return id;
  }
  const newId=crypto.randomUUID();
  const changed=await db.prepare(`INSERT INTO weather_schedule(id,user_id,city,date,title,start_time,end_time,scene,setting)
    SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM weather_schedule WHERE user_id=? AND city=? AND date=?) < 8`)
    .bind(newId,userId,city.id,expected,title.trim(),start,end,scene,setting,userId,city.id,expected).run();
  if(!changed.meta.changes)throw new PlanningError(409,'每个地点每天最多保存 8 项日程。');
  return newId;
}

export async function removeWeatherEvent(db,userId,id){
  if(!scheduleIdFormat.test(id))throw new PlanningError(404,'日程不存在。');
  const changed=await db.prepare('DELETE FROM weather_schedule WHERE id=? AND user_id=?').bind(id,userId).run();
  if(!changed.meta.changes)throw new PlanningError(404,'日程不存在或已被删除。');
}

export function addScheduleForecast(schedule,weather,selection){
  const events=schedule.events.map(event=>{
    const start=schedule.date+'T'+event.start,end=schedule.date+'T'+event.end;
    const startHour=start.slice(0,13)+':00';
    const forecast=(weather.scheduleHours||[]).filter(hour=>hour.time>=startHour&&hour.time<end);
    const expected=Math.ceil((Number(event.end.slice(0,2))*60+Number(event.end.slice(3)))/60)-Number(event.start.slice(0,2));
    const distinct=new Set(forecast.map(h=>h.time));
    if(!forecast.length||distinct.size!==expected)return {...event,forecast:null};
    const temperatures=forecast.map(h=>h.temperature);
    const feels=forecast.map(h=>Number.isFinite(h.feelsLike)?h.feelsLike:h.temperature);
    const probabilities=forecast.map(h=>h.rainProbability).filter(Number.isFinite);
    const rain=forecast.some(h=>h.rainProbability>=50||h.precipitation===true||(h.code>=51&&h.code<=99));
    const low=Math.min(...temperatures),high=Math.max(...temperatures);
    const tips=[];
    if(rain)tips.push(event.setting==='室内'?'往返路上可带雨具。':'备好雨具，户外有降水时可改走有遮挡的路线。');
    if(event.setting==='室内')tips.push('外层选方便穿脱的款式，进室内后按体感调整。');
    else if(high-low>=6)tips.push('时段内温差较大，选便于增减的叠穿。');
    if(event.scene==='正式会面')tips.push('优先选线条利落、配色统一的单品。');
    if(event.scene==='户外运动')tips.push('选择便于活动的衣物与抓地稳的鞋，备一层停下时可穿的外衣。');
    if(!tips.length)tips.push(low<16?'留一层外衣，出门时注意保暖。':'内搭选透气面料，按体感增减外层。');
    return {...event,forecast:{low,high,lowFeels:Math.min(...feels),rain,rainProbability:probabilities.length?Math.max(...probabilities):null,tips,stale:weather.stale}};
  });
  const active=selection==='none'?null:selection?events.find(e=>e.id===selection)||null:
    events.find(e=>!schedule.today||e.end>schedule.now)||null;
  const {now,today,...publicSchedule}=schedule;
  return {...publicSchedule,events,activeEventId:active?.id??null};
}
