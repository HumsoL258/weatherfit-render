import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../worker/index.js';
import {localWeatherTime} from '../worker/planning.js';
import {makeDB,makeBucket,request,upload,weatherFixture} from './helpers.mjs';

const suzhou={id:1886760,name:'苏州',admin1:'江苏',country:'中国',latitude:31.30,longitude:120.61,timezone:'Asia/Shanghai'};
const referenceCity='geo-'+suzhou.id;
const placeSearch='/api/locations/search?'+new URLSearchParams({q:'苏州市'});
const call=(app,env,path,options)=>app.fetch(request(path,options),env);
async function makeApp(fetcher){
  const env={DB:makeDB(),BUCKET:makeBucket()},app=createApp({},fetcher);
  for(const user of ['alice','bob']){
    const response=await call(app,env,'/api/profile',{method:'POST',user,json:{city:'hangzhou',style:'简约自然'}});
    assert.equal(response.status,200);
  }
  return {app,env};
}

test('city search keeps valid distinct matches, persists the chosen city per account and fetches its coordinates',async()=>{
  const requests=[];
  const {app,env}=await makeApp(async url=>{
    const parsed=new URL(url);
    requests.push(parsed);
    if(parsed.hostname==='geocoding-api.open-meteo.com')return Response.json({results:[suzhou,
      {...suzhou,id:7000000,admin1:'其他省份',latitude:37}, {...suzhou,id:2,latitude:200}, {...suzhou,id:3,timezone:'not-an-iana-zone'}
    ]});
    return Response.json(weatherFixture(21));
  });
  assert.equal((await call(app,env,placeSearch,{user:null})).status,401);
  assert.equal((await call(app,env,'/api/weather?city=geo-99999999999')).status,400);
  const {locations}=await (await call(app,env,placeSearch)).json();
  assert.equal(requests[0].searchParams.get('name'),'苏州');
  assert.deepEqual(locations.map(place=>place.region),['江苏 · 中国','其他省份 · 中国']);
  const saved=await call(app,env,'/api/profile',{method:'POST',json:{city:referenceCity,style:'简约自然'}});
  assert.equal(saved.status,200);
  assert.equal((await (await call(createApp(),env,'/api/me')).json()).user.location.name,'苏州');
  assert.equal((await (await call(app,env,'/api/me',{user:'bob'})).json()).user.city,'hangzhou');
  const weather=await (await call(app,env,'/api/weather')).json();
  assert.equal(weather.city,referenceCity);
  assert.equal(weather.cityName,'苏州');
  assert.equal(requests[1].searchParams.get('latitude'),String(suzhou.latitude));
  assert.equal(requests[1].searchParams.get('timezone'),suzhou.timezone);
});

function multiDayWeather(){
  const timezone='Asia/Shanghai';
  const current=localWeatherTime(Date.now(),timezone);
  const day0=Date.parse(current.slice(0,10)+'T00:00:00Z');
  const weather=weatherFixture(28);
  const time=Array.from({length:48},(_,i)=>new Date(day0+i*3600000).toISOString().slice(0,16));
  const cold=(i)=>i===32;
  weather.current.time=current;
  weather.hourly={
    time,temperature_2m:time.map((_,i)=>cold(i)?5:28),
    apparent_temperature:time.map((_,i)=>cold(i)?2:28),
    precipitation_probability:time.map((_,i)=>cold(i)?86:5),
    weather_code:time.map((_,i)=>cold(i)?61:0)
  };
  return weather;
}

test('tomorrow schedule uses the activity time, weather and scene, and is private across accounts and cities',async()=>{
  const {app,env}=await makeApp(async()=>Response.json(multiDayWeather()));
  const add=async(name,warmth,style)=>{
    const form=upload(name,'上装',String(warmth));
    form.set('style',style);
    const {garment}=await(await call(app,env,'/api/garments',{method:'POST',body:form})).json();
    return garment.id;
  };
  const warm=await add('正式厚上装',4,'经典质感');
  const casual=await add('轻薄上装',1,'简约自然');
  const plan=await (await call(app,env,'/api/schedule?day=tomorrow')).json();
  const event={date:plan.date,day:'tomorrow',title:'客户会面',start:'08:00',end:'09:00',scene:'正式会面',setting:'室内'};
  assert.equal((await call(app,env,'/api/schedule',{method:'POST',json:event})).status,201);
  const recommended=await (await call(app,env,'/api/recommendations?day=tomorrow')).json();
  const item=recommended.plan.events[0];
  assert.equal(recommended.plan.activeEventId,item.id);
  assert.equal(item.forecast.low,5);
  assert.equal(item.forecast.lowFeels,2);
  assert.equal(item.forecast.rainProbability,86);
  assert.equal(recommended.outfits[0].items[0],warm);
  assert.equal(recommended.outfits[0].scene,'正式会面');
  assert.match(recommended.outfits[0].reason,/雨具/);
  assert.equal(recommended.weather.scheduleHours,undefined);
  const baseline=await (await call(app,env,'/api/recommendations?day=tomorrow&event=none')).json();
  assert.equal(baseline.plan.activeEventId,null);
  assert.equal(baseline.outfits[0].items[0],casual);
  const path='/api/schedule/'+item.id;
  assert.equal((await (await call(app,env,'/api/schedule?day=tomorrow',{user:'bob'})).json()).events.length,0);
  assert.equal((await (await call(app,env,'/api/schedule?city=beijing&day=tomorrow')).json()).events.length,0);
  assert.equal((await call(app,env,path,{method:'DELETE',user:'bob'})).status,404);
  assert.equal((await call(app,env,path,{method:'PUT',user:'bob',json:event})).status,404);
  assert.equal((await call(app,env,path,{method:'PUT',json:{...event,end:'07:30'}})).status,400);
  assert.equal((await call(app,env,path,{method:'PUT',json:{...event,title:'改为线上沟通'}})).status,200);
  assert.equal((await (await call(app,env,'/api/schedule?day=tomorrow')).json()).events[0].title,'改为线上沟通');
  assert.equal((await call(app,env,path,{method:'DELETE'})).status,200);
});

test('a missing activity forecast does not substitute current weather or hide the schedule',async()=>{
  const {app,env}=await makeApp(async()=>Response.json(weatherFixture(28)));
  const {date}=await (await call(app,env,'/api/schedule?day=tomorrow')).json();
  await call(app,env,'/api/garments',{method:'POST',body:upload()});
  const response=await call(app,env,'/api/schedule',{method:'POST',json:{date,day:'tomorrow',title:'晨跑',start:'23:00',end:'23:50',scene:'户外运动',setting:'户外'}});
  assert.equal(response.status,201);
  const result=await (await call(app,env,'/api/recommendations?day=tomorrow')).json();
  assert.equal(result.plan.events[0].forecast,null);
  assert.deepEqual(result.outfits,[]);
});
