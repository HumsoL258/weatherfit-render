import {handleFit} from './fit.js';
import {handleModeling,handleModelAgent,deleteGarmentModels} from './modeling.js';
import {handleProducts} from './products.js';
import {handleAI,deleteGarmentAI} from './ai.js';
import {PlanningError,PLAN_DAYS,PLAN_SCENES,localWeatherTime,findWeatherCity,searchWeatherCities,loadWeatherSchedule,loadPackingSchedule,saveWeatherEvent,removeWeatherEvent,addScheduleForecast} from './planning.js';
import {measurePurchase,planPacking,warmthForTemperature} from './wardrobe-insights.js';
import {guestIdentity,independentIdentity,handleAccount,startGuestSession} from './auth.js';
const CITY_LIST=[
  {id:'hangzhou',name:'杭州',latitude:30.2741,longitude:120.1551},
  {id:'shanghai',name:'上海',latitude:31.2304,longitude:121.4737},
  {id:'beijing',name:'北京',latitude:39.9042,longitude:116.4074},
  {id:'guangzhou',name:'广州',latitude:23.1291,longitude:113.2644},
  {id:'chengdu',name:'成都',latitude:30.5728,longitude:104.0668},
  {id:'shenzhen',name:'深圳',latitude:22.5431,longitude:114.0579},
  {id:'wuhan',name:'武汉',latitude:30.5928,longitude:114.3055},
  {id:'nanjing',name:'南京',latitude:32.0603,longitude:118.7969}
];
const CATEGORIES=['上装','下装','外套','鞋履','套装'];
const STYLES=['百搭','简约自然','活力休闲','经典质感'];
const SCENES=PLAN_SCENES;
const MAX_IMAGE=2*1024*1024;
const noStore={'X-WeatherFit-Version':'measured-fitting-1','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};
class HttpError extends Error{constructor(status,message,code='REQUEST_ERROR'){super(message);this.status=status;this.code=code}}
function json(data,status=200){return Response.json(data,{status,headers:noStore})}
function identity(request){const id=request.headers.get('oai-authenticated-user-id');const email=request.headers.get('oai-authenticated-user-email');if(!id||!email)return null;let name=request.headers.get('oai-authenticated-user-full-name')||'';if(request.headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8'){try{name=decodeURIComponent(name)}catch{name=''}}return {id,displayName:name||email.split('@')[0]}}
function text(value,max,label){if(typeof value!=='string'||!value.trim()||value.trim().length>max)throw new HttpError(400,`${label}不能为空，且最多 ${max} 个字符。`);return value.trim()}
function choice(value,list,label){if(!list.includes(value))throw new HttpError(400,`${label}无效。`);return value}
function integer(value,min,max,label){const n=Number(value);if(!Number.isInteger(n)||n<min||n>max)throw new HttpError(400,`${label}无效。`);return n}
async function boundedBody(request,max){if(Number(request.headers.get('Content-Length')||0)>max)throw new HttpError(413,'请求过大，请选择 2MB 以内的图片。');const reader=request.body?.getReader();if(!reader)return new Uint8Array();const chunks=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw new HttpError(413,'请求过大，请选择 2MB 以内的图片。')}chunks.push(value)}}finally{reader.releaseLock()}const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}return bytes}
async function bodyJSON(request){try{return JSON.parse(new TextDecoder().decode(await boundedBody(request,16000)))}catch(error){if(error instanceof HttpError)throw error;throw new HttpError(400,'请求数据格式错误。')}}
async function all(db,sql,...values){return (await db.prepare(sql).bind(...values).all()).results||[]}
function publicGarment(row){return {id:row.id,name:row.name,category:row.category,color:row.color,warmth:row.warmth,style:row.style,status:row.status,createdAt:row.created_at,image:row.cutout_key?`/api/garments/${row.id}/cutout`:`/api/garments/${row.id}/image`,originalImage:`/api/garments/${row.id}/image`,cutout:row.cutout_key?`/api/garments/${row.id}/cutout`:null,analysis:row.analysis_json?JSON.parse(row.analysis_json):null,source:row.source_json?JSON.parse(row.source_json):null}}
function publicProfile(row,user,location){return {id:user.id,location,loginMethod:user.method||'chatgpt',displayName:row?.display_name||user.displayName,city:row?.city||'hangzhou',style:row?.style||'简约自然',sensitivity:row?.sensitivity||0,created:!!row}}
async function limit(db,userId,action,max){const now=Date.now(),slot=Math.floor(now/600000),key=`${userId}:${action}:${slot}`;const row=await db.prepare('INSERT INTO rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count < ? RETURNING count').bind(key,now+1200000,max).first();if(!row)throw new HttpError(429,'操作过于频繁，请稍后重试。');await db.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(now).run()}
function describe(code){if(code===0)return '晴';if(code<=3)return '多云';if(code<=48)return '有雾';if(code<=67||code>=80&&code<=82)return '有雨';if(code<=77||code===85||code===86)return '有雪';if(code>=95)return '雷雨';return '天气变化'}
function validateWeather(data,city){
  const c=data.current,d=data.daily,h=data.hourly;
  if(!c||![c.temperature_2m,c.apparent_temperature,c.relative_humidity_2m,c.weather_code,c.wind_speed_10m,d?.temperature_2m_min?.[0],d?.temperature_2m_max?.[0]].every(Number.isFinite)||
     !Array.isArray(h?.time)||!Array.isArray(h?.temperature_2m)||!Array.isArray(h.weather_code)||typeof c.time!=='string')throw new Error('Malformed weather response');
  const forecast=h.time.slice(0,PLAN_DAYS*24).map((time,i)=>({time,temperature:h.temperature_2m[i],feelsLike:h.apparent_temperature?.[i]??null,
    code:h.weather_code[i],rainProbability:h.precipitation_probability?.[i]??null}))
    .filter(hour=>typeof hour.time==='string'&&Number.isFinite(hour.temperature)&&Number.isFinite(hour.code));
  const index=forecast.findIndex(hour=>hour.time>=c.time);
  const hours=index<0?[]:forecast.slice(index,index+6);
  if(hours.length<4)throw new Error('Incomplete hourly forecast');
  return {city:city.id,cityName:city.name,temperature:c.temperature_2m,feelsLike:c.apparent_temperature,humidity:c.relative_humidity_2m,windSpeed:c.wind_speed_10m,
    code:c.weather_code,description:describe(c.weather_code),low:d.temperature_2m_min[0],high:d.temperature_2m_max[0],precipitationProbability:d.precipitation_probability_max?.[0]??null,
    source:'Open-Meteo',sourceUrl:'https://open-meteo.com/',dataTime:c.time,timezone:city.timezone,fetchedAt:new Date().toISOString(),hours,scheduleHours:forecast,forecastDays:PLAN_DAYS,stale:false};
}
const WEATHER_AGENT='WeatherFit/1.0 (+https://weatherfit-wardrobe-demo.luan15650276659.chatgpt.site/)';
function publicWeather(weather,includeSchedule){const {_metSeries,_lastModified,scheduleHours,forecastDays,...result}=weather;return includeSchedule?{...result,scheduleHours}:result}

function metCode(symbol=''){if(symbol.includes('thunder'))return 95;if(symbol.includes('snow'))return 73;if(symbol.includes('sleet'))return 68;if(symbol.includes('rain'))return 61;if(symbol.includes('fog'))return 45;if(symbol.startsWith('clearsky'))return 0;if(symbol.startsWith('fair'))return 1;if(symbol.startsWith('partlycloudy'))return 2;return 3}
function normalizeMet(series,city,fetchedAt=new Date().toISOString()){
  if(!Array.isArray(series))throw new Error('Malformed MET Norway timeseries');
  const hour=Math.floor(Date.now()/3600000)*3600000;
  const upcoming=series.filter(s=>Date.parse(s.time)>=hour);
  if(upcoming.length<6)throw new Error('Incomplete MET Norway forecast');
  const current=upcoming[0],details=current.data?.instant?.details;
  if(!details||![details.air_temperature,details.relative_humidity,details.wind_speed].every(Number.isFinite))throw new Error('Malformed MET Norway current weather');
  const symbol=s=>(s.data?.next_1_hours||s.data?.next_6_hours||{}).summary?.symbol_code||'';
  const scheduleHours=upcoming.filter(s=>Date.parse(s.time)<hour+72*3600000).map(s=>({
    time:localWeatherTime(s.time,city.timezone),temperature:s.data?.instant?.details?.air_temperature,code:metCode(symbol(s)),
    rainProbability:null,precipitation:(s.data?.next_1_hours||s.data?.next_6_hours)?.details?.precipitation_amount>0.1
  })).filter(h=>Number.isFinite(h.temperature));
  const hours=scheduleHours.slice(0,6);
  const temperatures=upcoming.filter(s=>Date.parse(s.time)<hour+24*3600000).map(s=>s.data?.instant?.details?.air_temperature);
  if(hours.length<6||!temperatures.length||temperatures.some(t=>!Number.isFinite(t)))throw new Error('Malformed MET Norway hourly temperatures');
  const code=metCode(symbol(current));
  return {city:city.id,cityName:city.name,temperature:details.air_temperature,feelsLike:null,humidity:details.relative_humidity,windSpeed:Math.round(details.wind_speed*3.6*10)/10,code,description:describe(code),low:Math.min(...temperatures),high:Math.max(...temperatures),rangeLabel:'未来24小时',precipitationProbability:null,expectedRain:upcoming.slice(0,6).some(s=>(s.data?.next_1_hours||s.data?.next_6_hours)?.details?.precipitation_amount>0.1),source:'MET Norway',sourceUrl:'https://api.met.no/doc/Locationforecast/2.0',dataTime:localWeatherTime(current.time,city.timezone),timezone:city.timezone,fetchedAt,hours,scheduleHours,stale:false,_metSeries:series};
}
export async function getWeather(env,cityId,fetcher=fetch,{includeSchedule=false}={}){
  const city=await findWeatherCity(env.DB,cityId,CITY_LIST);
  const cached=await env.DB.prepare('SELECT payload,expires_at FROM weather_cache WHERE city=?').bind(city.id).first();
  let previous=null;try{if(cached)previous=JSON.parse(cached.payload)}catch{}
  if(previous&&cached.expires_at>Date.now()&&(!includeSchedule||previous.forecastDays===PLAN_DAYS||previous._metSeries)){
    if(previous._metSeries)try{return {...publicWeather(normalizeMet(previous._metSeries,city,previous.fetchedAt),includeSchedule),cached:true}}catch{}
    else return {...publicWeather(previous,includeSchedule),cached:true};
  }
  const store=async(result,expiresAt)=>{await env.DB.prepare('INSERT INTO weather_cache (city,payload,expires_at) VALUES (?,?,?) ON CONFLICT(city) DO UPDATE SET payload=excluded.payload,expires_at=excluded.expires_at').bind(city.id,JSON.stringify(result),expiresAt).run();return publicWeather(result,includeSchedule)};
  const url=new URL('https://api.open-meteo.com/v1/forecast');url.search=new URLSearchParams({latitude:String(city.latitude),longitude:String(city.longitude),current:'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m',hourly:'temperature_2m,apparent_temperature,weather_code,precipitation_probability',daily:'temperature_2m_max,temperature_2m_min,precipitation_probability_max',timezone:city.timezone,forecast_days:String(PLAN_DAYS),wind_speed_unit:'kmh'}).toString();
  let stage='fetch',status=0;
  try{
    const response=await fetcher(url.href,{headers:{Accept:'application/json','User-Agent':WEATHER_AGENT},signal:AbortSignal.timeout(8000)});status=response.status;
    if(!response.ok)throw new Error('Upstream HTTP '+status);
    stage='decode';const result=validateWeather(await response.json(),city);result.rangeLabel='今日';stage='cache';return await store(result,Date.now()+600000);
  }catch(error){console.error(JSON.stringify({event:'weather_provider_failure',provider:'Open-Meteo',city:city.id,stage,status,reason:String(error.message).slice(0,180)}));}
  stage='fetch';status=0;
  try{
    const headers={Accept:'application/json','User-Agent':WEATHER_AGENT};
    if(previous?._lastModified)headers['If-Modified-Since']=previous._lastModified;
    const response=await fetcher(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${city.latitude.toFixed(4)}&lon=${city.longitude.toFixed(4)}`,{headers,signal:AbortSignal.timeout(8000)});status=response.status;
    const expiresAt=Math.max(Date.now()+600000,Date.parse(response.headers.get('Expires')||'')||0);
    if(status===304&&previous?._metSeries)return await store({...normalizeMet(previous._metSeries,city),_lastModified:previous._lastModified},expiresAt);
    if(!response.ok)throw new Error('Upstream HTTP '+status);
    stage='decode';const data=await response.json();const result=normalizeMet(data.properties?.timeseries,city);result._lastModified=response.headers.get('Last-Modified')||'';stage='cache';return await store(result,expiresAt);
  }catch(error){console.error(JSON.stringify({event:'weather_provider_failure',provider:'MET Norway',city:city.id,stage,status,reason:String(error.message).slice(0,180)}));}
  if(previous&&Date.now()-Date.parse(previous.fetchedAt)<21600000)return {...publicWeather(previous,includeSchedule),stale:true,cached:true};
  throw new HttpError(502,'天气服务暂时不可用，请稍后刷新。当前不会使用演示天气替代。','WEATHER_UNAVAILABLE');
}
export function recommend(garments,weather,{scene='日常通勤',style='简约自然',sensitivity=0,event=null}={}){
  const usable=garments.filter(g=>g.status==='可穿');
  if(event&&!event.forecast)return {outfits:[],available:usable.length,method:'日程天气推荐',weatherTime:weather.dataTime};
  const temperatures=weather.hours.slice(0,4).map(h=>h.temperature);
  const feels=Number.isFinite(weather.feelsLike)?weather.feelsLike:weather.temperature;
  const period=event?.forecast;
  const plannedTemperature=period?[...new Set([Math.round(period.low),Math.round(period.high)])].join('–'):'';
  const temp=(period?.lowFeels??Math.min(feels,...temperatures))+sensitivity*2;
  const target=warmthForTemperature(temp);
  const rain=period?period.rain:weather.precipitationProbability>=50||weather.expectedRain===true;
  const sceneStyle={'正式会面':'经典质感','周末出游':'活力休闲','户外运动':'活力休闲','校园日常':'简约自然'}[scene];
  const rank=(category)=>usable.filter(g=>g.category===category).sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id));function score(g){let desired=g.category==='外套'?Math.min(4,target+1):target;return 100-Math.abs(g.warmth-desired)*22+(g.style===style?15:g.style==='百搭'?8:0)+(g.style===sceneStyle?(event?28:14):0)}const tops=rank('上装'),bottoms=rank('下装'),sets=rank('套装'),coats=rank('外套'),shoes=rank('鞋履');const combos=[];for(let i=0;i<3;i++){const selected=[];const missing=[];if(sets.length&&(i===1||!tops.length||!bottoms.length)){selected.push(sets[i%sets.length])}else{if(tops.length)selected.push(tops[i%tops.length]);else missing.push('上装');if(bottoms.length)selected.push(bottoms[(i===2?1:0)%bottoms.length]);else missing.push('下装')}if(temp<21){if(coats.length)selected.push(coats[i%coats.length]);else missing.push('外套')}if(shoes.length)selected.push(shoes[i%shoes.length]);else missing.push('鞋履');if(!selected.length)continue;const ids=selected.map(g=>g.id);const id=ids.join('_');if(combos.some(c=>c.id===id))continue;const mismatched=selected.filter(g=>Math.abs(g.warmth-(g.category==='外套'?Math.min(4,target+1):target))>1);const notes=period?[`「${event.title}」${event.start}–${event.end} 预计 ${plannedTemperature}℃。`,...period.tips]:[
      `根据 ${weather.cityName} ${weather.dataTime.slice(11,16)} 的天气，${Number.isFinite(weather.feelsLike)?'体感':'气温'} ${Math.round(feels)}℃，未来数小时最低约 ${Math.round(Math.min(...temperatures))}℃。`,
      temp<16?'优先选择较厚衣物，出门注意保暖。':temp<24?'适合适度叠穿，室内可按体感调整。':'优先轻薄衣物，避免过度保暖。'];
    if(rain&&!period)notes.push('预报有降水，记得雨具；鞋履防水性尚未采集。');
    if(mismatched.length)notes.push('衣橱中部分单品厚薄与天气不完全匹配，请自行增减。');if(weather.stale)notes.push('天气服务异常，本建议使用已标注时间的历史缓存。');combos.push({id,title:scene==='正式会面'?'从容赴约':i===1?'换一种日常':'今天，穿得刚刚好',items:ids,missing,reason:notes.join(''),scene,style,weatherTime:weather.dataTime,complete:missing.length===0})}return {outfits:combos,available:usable.length,method:event?'日程天气推荐':'天气规则推荐',weatherTime:weather.dataTime}}

function validImage(bytes,type){return type==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255||type==='image/png'&&[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b)||type==='image/webp'&&new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP'}
export function createApp(assets={},fetcher=fetch){return {async fetch(request,env,ctx){const url=new URL(request.url);try{
    if(!url.pathname.startsWith('/api/')){const asset=assets[url.pathname==='/'?'/index.html':url.pathname];if(!asset)return new Response('Not found',{status:404,headers:noStore});if(!['GET','HEAD'].includes(request.method))throw new HttpError(405,'Method not allowed');return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0)),{headers:{...noStore,'Content-Type':asset.type,'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'"}})}
    if(url.pathname.startsWith('/api/modeling/agent/')){if(!env.DB||!env.BUCKET)return json({error:'云端存储不可用。'},503);return await handleModelAgent(request,env,fetcher,getWeather);}
    if(!env.DB||!env.BUCKET)throw new HttpError(503,'云端存储正在配置，请稍后重试。','STORAGE_UNAVAILABLE');
    const legacyUser=env.AUTH_LEGACY_ENABLED==='0'?null:identity(request);
    const guestMode=env.WEATHERFIT_GUEST_MODE==='1';
    if(url.pathname.startsWith('/api/auth/')){
      if(!guestMode)return await handleAccount(request,env,{legacyUser,fetcher,bodyJSON});
      if(url.pathname==='/api/auth/status'&&request.method==='GET'){
        return json({guestMode:true,channels:{email:false,phone:false},legacy:false,platformSignedIn:false});
      }
      if(url.pathname!=='/api/auth/guest')throw new HttpError(404,'衣境已启用免登录模式。');
      if(request.method!=='POST')throw new HttpError(405,'请求方式无效。');
      if(request.headers.get('Origin')!==url.origin)throw new HttpError(403,'请求来源不受信任。','INVALID_ORIGIN');
      if(await independentIdentity(request,env.DB)||await guestIdentity(request,env.DB))return json({ok:true});
      await limit(env.DB,'guest','new-session',300);
      return await startGuestSession(env.DB);
    }
    const user=await independentIdentity(request,env.DB)||(guestMode?await guestIdentity(request,env.DB):legacyUser);
    if(!user)throw new HttpError(401,guestMode?'请刷新页面，重新打开你的衣橱。':'请先登录，登录后衣橱会随账号同步。','AUTH_REQUIRED');
    if(!['GET','HEAD'].includes(request.method)){const origin=request.headers.get('Origin');if(!origin||origin!==url.origin)throw new HttpError(403,'请求来源不受信任。','INVALID_ORIGIN');await limit(env.DB,user.id,'write',80)}
    const db=env.DB;
    if(url.pathname==='/api/me'&&request.method==='GET'){
      const row=await db.prepare('SELECT * FROM profiles WHERE id=?').bind(user.id).first();
      const location=await findWeatherCity(db,row?.city||'hangzhou',CITY_LIST);
      return json({user:publicProfile(row,user,location),cities:CITY_LIST,loginProvider:user.method||'ChatGPT'});
    }
    if(url.pathname==='/api/locations/search'&&request.method==='GET'){
      await limit(db,user.id,'weather-city-search',24);
      return json(await searchWeatherCities(db,url.searchParams.get('q'),CITY_LIST,fetcher,WEATHER_AGENT));
    }
    if(url.pathname==='/api/profile'&&request.method==='POST'){const input=await bodyJSON(request);const location=await findWeatherCity(db,input.city,CITY_LIST);const city=location.id,style=choice(input.style,STYLES.slice(1),'风格'),sensitivity=integer(input.sensitivity??0,-1,1,'冷热偏好');const name=text(input.displayName||user.displayName,60,'昵称'),now=new Date().toISOString();await db.prepare('INSERT INTO profiles (id,display_name,city,style,sensitivity,created_at,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name,city=excluded.city,style=excluded.style,sensitivity=excluded.sensitivity,updated_at=excluded.updated_at').bind(user.id,name,city,style,sensitivity,now,now).run();return json({user:publicProfile(await db.prepare('SELECT * FROM profiles WHERE id=?').bind(user.id).first(),user,location)})}
    const profile=await db.prepare('SELECT * FROM profiles WHERE id=?').bind(user.id).first();if(!profile)throw new HttpError(409,'请先完成首次登录档案。','PROFILE_REQUIRED');
    const fitResponse=await handleFit(request,env,{user,bodyJSON,limit});if(fitResponse)return fitResponse;
    const modelingResponse=await handleModeling(request,env,{user,bodyJSON,limit});if(modelingResponse)return modelingResponse;
    const productResponse=await handleProducts(request,env,{user,fetcher,bodyJSON,limit,publicGarment});if(productResponse)return productResponse;
    const aiResponse=await handleAI(request,env,{user,profile,fetcher,getWeather,resolveCity:id=>findWeatherCity(db,id,CITY_LIST)});if(aiResponse)return aiResponse;
    if(url.pathname==='/api/schedule/packing'&&request.method==='GET'){
      const city=await findWeatherCity(db,url.searchParams.get('city')||profile.city,CITY_LIST);
      const start=url.searchParams.get('start'),end=url.searchParams.get('end');
      await limit(db,user.id,'packing',30);
      const schedules=await loadPackingSchedule(db,user.id,city,start,end);
      let weather={};
      if(schedules.some(schedule=>schedule.events.length)){
        try{weather=await getWeather(env,city.id,fetcher,{includeSchedule:true})}
        catch(error){if(!(error instanceof HttpError)||error.code!=='WEATHER_UNAVAILABLE')throw error}
      }
      const events=schedules.flatMap(schedule=>addScheduleForecast(schedule,weather,'none').events.map(event=>({...event,date:schedule.date})));
      const garments=events.length?(await all(db,"SELECT * FROM garments WHERE user_id=? AND status='可穿'",user.id)).map(publicGarment):[];
      return json({city:city.name,start,end,weatherTime:weather.dataTime??null,stale:Boolean(weather.stale),...planPacking(garments,events,profile.sensitivity)});
    }
    if(url.pathname==='/api/wardrobe/purchase-impact'&&request.method==='POST'){
      await limit(db,user.id,'purchase-impact',40);
      const input=await bodyJSON(request);
      const scene=choice(input?.scene||'日常通勤',SCENES,'场景');
      let candidate;
      if(input?.garmentId!==undefined){
        const row=await db.prepare("SELECT * FROM garments WHERE user_id=? AND id=? AND status='待购'").bind(user.id,text(input.garmentId,36,'待购衣物')).first();
        if(!row)throw new HttpError(404,'待购衣物不存在或状态已改变。');
        candidate=publicGarment(row);
      }else{
        candidate={id:null,name:text(input?.name,40,'名称'),color:text(input?.color,15,'颜色'),category:choice(input?.category,CATEGORIES,'分类'),
          warmth:integer(input?.warmth,1,4,'厚薄'),style:choice(input?.style,STYLES,'风格')};
      }
      const garments=(await all(db,"SELECT * FROM garments WHERE user_id=? AND status='可穿'",user.id)).map(publicGarment);
      return json(measurePurchase(garments,candidate,scene));
    }
    const scheduleRoute=url.pathname.match(/^\/api\/schedule(?:\/([a-f0-9-]{36}))?$/);
    if(scheduleRoute){
      const id=scheduleRoute[1];
      if(id&&request.method==='DELETE'){await removeWeatherEvent(db,user.id,id);return json({ok:true});}
      if(!id&&request.method==='GET'){
        const city=await findWeatherCity(db,url.searchParams.get('city')||profile.city,CITY_LIST);
        return json(addScheduleForecast(await loadWeatherSchedule(db,user.id,city,url.searchParams.get('day')),{},'none'));
      }
      if((!id&&request.method==='POST')||(id&&request.method==='PUT')){
        const input=await bodyJSON(request);
        const city=await findWeatherCity(db,input?.city||profile.city,CITY_LIST);
        const savedId=await saveWeatherEvent(db,user.id,city,input,id);
        return json({id:savedId},id?200:201);
      }
    }
    if(url.pathname==='/api/weather'&&request.method==='GET'){await limit(db,user.id,'weather',60);return json(await getWeather(env,url.searchParams.get('city')||profile.city,fetcher))}
    if(url.pathname==='/api/garments'&&request.method==='GET'){return json({garments:(await all(db,'SELECT * FROM garments WHERE user_id=? ORDER BY created_at DESC',user.id)).map(publicGarment)})}
    if(url.pathname==='/api/garments'&&request.method==='POST'){
      if(!request.headers.get('Content-Type')?.startsWith('multipart/form-data'))throw new HttpError(400,'请上传衣物图片与属性。');
      const uploadKey=request.headers.get('X-WeatherFit-Upload');
      if(uploadKey&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(uploadKey))throw new HttpError(400,'上传编号无效，请重新选择照片。');
      const raw=await boundedBody(request,MAX_IMAGE+16384);
      const prior=()=>uploadKey?db.prepare("SELECT * FROM garments WHERE user_id=? AND upload_key=? AND status!='删除中'").bind(user.id,uploadKey).first():null;
      const existing=await prior();
      if(existing)return json({garment:publicGarment(existing)});
      const form=await new Request(request.url,{method:'POST',headers:request.headers,body:raw}).formData();
      const file=form.get('image');
      if(!file||typeof file==='string'||!file.size||file.size>MAX_IMAGE)throw new HttpError(400,'请选择 2MB 以内的有效图片。');
      const data=new Uint8Array(await file.arrayBuffer());
      if(!validImage(data,file.type))throw new HttpError(400,'只接受有效的 JPG、PNG 或 WebP 图片。');
      const name=text(form.get('name'),40,'名称'),category=choice(form.get('category'),CATEGORIES,'分类');
      const color=text(form.get('color'),15,'颜色'),warmth=integer(form.get('warmth'),1,4,'厚薄'),style=choice(form.get('style')||'百搭',STYLES,'风格');
      const id=crypto.randomUUID(),key='garments/'+id,now=new Date().toISOString();
      await env.BUCKET.put(key,data,{httpMetadata:{contentType:file.type}});
      try{
        const result=await db.prepare(`INSERT INTO garments (id,user_id,name,category,color,warmth,style,status,image_key,mime,created_at,upload_key)
          SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM garments WHERE user_id=?) < 100
          ON CONFLICT(user_id,upload_key) DO NOTHING`)
          .bind(id,user.id,name,category,color,warmth,style,'可穿',key,file.type,now,uploadKey,user.id).run();
        if(!result.meta.changes){
          const repeated=await prior();
          if(!repeated)throw new HttpError(409,'衣橱已满或该上传已被删除，请刷新后重试。');
          await env.BUCKET.delete(key);
          return json({garment:publicGarment(repeated)});
        }
      }catch(error){await env.BUCKET.delete(key);throw error}
      return json({garment:publicGarment(await db.prepare('SELECT * FROM garments WHERE id=? AND user_id=?').bind(id,user.id).first())},201);
    }
    const match=url.pathname.match(/^\/api\/garments\/([a-f0-9-]{36})(\/(?:image|cutout))?$/);if(match){const row=await db.prepare('SELECT * FROM garments WHERE id=? AND user_id=?').bind(match[1],user.id).first();if(!row)throw new HttpError(404,'衣物不存在或不属于当前账号。');if(row.status==='删除中'&&request.method!=='DELETE')throw new HttpError(409,'这件衣物正在删除，请稍后刷新。');if(match[2]&&request.method==='GET'){const key=match[2]==='/cutout'?row.cutout_key:row.image_key;if(!key)throw new HttpError(404,'衣物抠图尚未生成。');const object=await env.BUCKET.get(key);if(!object)throw new HttpError(404,'图片暂时不可用。');return new Response(object.body,{headers:{...noStore,'Content-Type':match[2]==='/cutout'?'image/png':row.mime,'Content-Disposition':'inline'}})}if(!match[2]&&request.method==='PATCH'){const input=await bodyJSON(request);const status=choice(input.status,['可穿','待洗','收纳','待购'],'衣物状态');await db.prepare("UPDATE garments SET status=? WHERE id=? AND user_id=? AND status!='删除中'").bind(status,row.id,user.id).run();return json({ok:true})}if(!match[2]&&request.method==='DELETE'){await db.prepare("UPDATE garments SET status='删除中' WHERE id=? AND user_id=?").bind(row.id,user.id).run();await deleteGarmentModels(env,user.id,row.id);await deleteGarmentAI(env,user.id,row.id);await env.BUCKET.delete(row.image_key);if(row.cutout_key)await env.BUCKET.delete(row.cutout_key);const favorites=await all(db,'SELECT id,garment_ids FROM favorites WHERE user_id=?',user.id);await db.batch([db.prepare('DELETE FROM garments WHERE id=? AND user_id=?').bind(row.id,user.id),...favorites.filter(f=>JSON.parse(f.garment_ids).includes(row.id)).map(f=>db.prepare('DELETE FROM favorites WHERE id=? AND user_id=?').bind(f.id,user.id))]);return json({ok:true})}}
    if(url.pathname==='/api/recommendations'&&request.method==='GET'){
      const defaultScene=choice(url.searchParams.get('scene')||'日常通勤',SCENES,'场景');
      const style=choice(url.searchParams.get('style')||profile.style,STYLES.slice(1),'风格');
      const city=await findWeatherCity(db,url.searchParams.get('city')||profile.city,CITY_LIST);
      const day=url.searchParams.get('day'),selection=url.searchParams.get('event');
      await limit(db,user.id,'weather',60);
      const schedule=await loadWeatherSchedule(db,user.id,city,day);
      const weather=await getWeather(env,city.id,fetcher,{includeSchedule:schedule.events.length>0});
      const plan=addScheduleForecast(schedule,weather,selection);
      const event=plan.events.find(e=>e.id===plan.activeEventId);
      const garments=(await all(db,'SELECT * FROM garments WHERE user_id=?',user.id)).map(publicGarment);
      return json({...recommend(garments,weather,{scene:event?.scene||defaultScene,style,sensitivity:profile.sensitivity,event}),weather:publicWeather(weather),plan});
    }
    if(url.pathname==='/api/favorites'&&request.method==='GET'){const rows=await all(db,'SELECT * FROM favorites WHERE user_id=? ORDER BY created_at DESC',user.id);return json({favorites:rows.map(r=>({id:r.id,title:r.title,items:JSON.parse(r.garment_ids),createdAt:r.created_at}))})}
    if(url.pathname==='/api/favorites'&&request.method==='POST'){const input=await bodyJSON(request);const title=text(input.title,60,'搭配名称');if(!Array.isArray(input.items)||!input.items.length||input.items.length>6||input.items.some(id=>typeof id!=='string'))throw new HttpError(400,'请选择有效衣物。');const items=[...new Set(input.items)];const owned=await all(db,`SELECT id FROM garments WHERE user_id=? AND id IN (${items.map(()=>'?').join(',')})`,user.id,...items);if(owned.length!==items.length)throw new HttpError(403,'只能收藏自己的衣物搭配。');const previous=await db.prepare('SELECT id FROM favorites WHERE user_id=? AND garment_ids=?').bind(user.id,JSON.stringify(items)).first();if(previous)return json({id:previous.id});const count=await db.prepare('SELECT COUNT(*) AS count FROM favorites WHERE user_id=?').bind(user.id).first();if(count.count>=100)throw new HttpError(409,'最多收藏 100 套搭配。');const id=crypto.randomUUID();await db.prepare('INSERT INTO favorites (id,user_id,title,garment_ids,created_at) VALUES (?,?,?,?,?)').bind(id,user.id,title,JSON.stringify(items),new Date().toISOString()).run();return json({id},201)}
    const favoriteMatch=url.pathname.match(/^\/api\/favorites\/([a-f0-9-]{36})$/);if(favoriteMatch&&request.method==='DELETE'){await db.prepare('DELETE FROM favorites WHERE id=? AND user_id=?').bind(favoriteMatch[1],user.id).run();return json({ok:true})}
    throw new HttpError(404,'接口不存在。');
  }catch(error){if(error instanceof HttpError||error instanceof PlanningError)return json({error:error.message,code:error.code},error.status);console.error('WeatherFit request failed',url.pathname,error?.name||'Error');return json({error:'云端服务暂时不可用，请稍后重试。',code:'SERVER_ERROR'},500)}}}}
export default createApp(typeof EMBEDDED_ASSETS==='undefined'?{}:EMBEDDED_ASSETS);
