import assert from 'node:assert/strict';
import test from 'node:test';
import {createApp} from '../worker/index.js';
import {localWeatherTime} from '../worker/planning.js';
import {planPacking} from '../worker/wardrobe-insights.js';
import {makeBucket,makeDB,request,upload,weatherFixture} from './helpers.mjs';

test('packing covers warm and cold activities with the smallest shared wardrobe and reports gaps',()=>{
  const garment=(id,category,warmth,style='百搭',status='可穿')=>({id,category,warmth,style,status});
  const event=(id,temp,scene)=>({id,title:id,forecast:temp===null?null:{lowFeels:temp,rain:false},scene});
  const garments=[garment('formal-set','套装',1,'经典质感'),garment('sport-set','套装',3,'活力休闲'),
    garment('top','上装',2),garment('bottom','下装',2),garment('shoes','鞋履',2),garment('coat','外套',4),
    garment('wishlist','套装',2,'百搭','待购')];
  const result=planPacking(garments,[event('meeting',28,'正式会面'),event('cold-run',10,'户外运动'),event('warm-run',27,'户外运动'),
    event('no-forecast',null,'日常通勤'),event('very-cold',1,'日常通勤')]);
  assert.equal(result.covered,3);
  assert.deepEqual(new Set(result.items.map(g=>g.id)),new Set(['top','bottom','shoes','coat']));
  assert.equal(result.separateCount,10);
  assert.equal(result.events[3].status,'forecast_missing');
  assert.equal(result.events[4].status,'wardrobe_gap');
  assert.ok(result.events[4].missing.includes('鞋履'));
});

test('week packing and buy-before-you-own work through authenticated APIs without modifying the wardrobe',async()=>{
  const weather=weatherFixture(27);
  const now=localWeatherTime(Date.now(),'Asia/Shanghai');
  const dayStart=Date.parse(now.slice(0,10)+'T00:00:00Z');
  const time=Array.from({length:168},(_,i)=>new Date(dayStart+i*3600000).toISOString().slice(0,16));
  weather.current.time=now;
  weather.hourly={time,temperature_2m:time.map(()=>27),apparent_temperature:time.map(()=>27),weather_code:time.map(()=>0)};
  const app=createApp({},async()=>Response.json(weather)),env={DB:makeDB(),BUCKET:makeBucket()};
  const call=(path,options)=>app.fetch(request(path,options),env);
  for(const user of ['alice','bob']){
    assert.equal((await call('/api/profile',{user,method:'POST',json:{city:'hangzhou',style:'简约自然'}})).status,200);
  }
  const {dates}=await (await call('/api/schedule')).json();
  assert.equal(dates.length,7);
  for(const [day,title,user] of [[dates[2],'校内交流','alice'],[dates[6],'拜访朋友','alice'],[dates[3],'他人的日程','bob']]){
    const response=await call('/api/schedule',{user,method:'POST',json:{day,date:day,title,start:'08:00',end:'09:00',scene:'日常通勤',setting:'室内'}});
    assert.equal(response.status,201);
  }
  async function add(name,category,user='alice',status='可穿'){
    const response=await call('/api/garments',{user,method:'POST',body:upload(name,category,'1')});
    assert.equal(response.status,201);
    const {garment}=await response.json();
    if(status!=='可穿')assert.equal((await call('/api/garments/'+garment.id,{user,method:'PATCH',json:{status}})).status,200);
    return garment;
  }
  const ownedTop=await add('已有上衣','上装');
  const ownedPants=await add('已有裤子','下装');
  const ownedShoes=await add('已有鞋子','鞋履');
  const pending=await add('待购上衣','上装','alice','待购');
  await add('他人的鞋子','鞋履','bob');
  await add('待洗裤子','下装','alice','待洗');
  const packingPath='/api/schedule/packing?'+new URLSearchParams({start:dates[0],end:dates[6]});
  assert.equal((await call(packingPath,{user:null})).status,401);
  const packing=await (await call(packingPath)).json();
  assert.equal(packing.covered,2);
  assert.equal(packing.separateCount,6);
  assert.deepEqual(packing.events.map(event=>event.title),['校内交流','拜访朋友']);
  assert.deepEqual(new Set(packing.items.map(garment=>garment.id)),new Set([ownedTop.id,ownedPants.id,ownedShoes.id]));

  const path='/api/wardrobe/purchase-impact';
  const {count,before,samples,alternatives}=await (await call(path,{method:'POST',json:{garmentId:pending.id}})).json();
  assert.equal(count,1);
  assert.equal(before,1);
  assert.deepEqual(samples[0].map(entry=>entry.id),[pending.id,ownedPants.id,ownedShoes.id]);
  assert.deepEqual(alternatives.map(entry=>entry.id),[ownedTop.id]);
  const draft={name:'候选衬衣',category:'上装',color:'白色',warmth:1,style:'百搭'};
  assert.equal((await (await call(path,{method:'POST',json:draft})).json()).count,1);
  assert.equal((await call(path,{user:'bob',method:'POST',json:{garmentId:pending.id}})).status,404);
  const {garments}=await (await call('/api/garments')).json();
  assert.equal(garments.length,5);
  assert.equal(garments.find(garment=>garment.id===pending.id).status,'待购');
});
