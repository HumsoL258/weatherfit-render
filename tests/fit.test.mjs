import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../worker/index.js';
import {validateBodyMeasurements,validateSizeChart,normalizedSize,evaluateFit} from '../worker/fit.js';
import {makeDB,makeBucket,request,upload} from './helpers.mjs';
const body={height:170,chest:92,waist:74,hip:98,shoulder:40,inseam:76,tolerance:1};
const chart={template:'shirt',basis:'circumference',fabric:'nonstretch',tolerance:1,source:'实测成衣',sizes:[{label:'S',chest:94,waist:76,shoulder:39,length:62},{label:'M',chest:100,waist:80,shoulder:41,length:66},{label:'L',chest:110,waist:92,shoulder:44,length:70}]};
async function setup(){const app=createApp(),env={DB:makeDB(),BUCKET:makeBucket()};for(const user of ['alice','bob'])await app.fetch(request('/api/profile',{user,method:'POST',json:{displayName:user,city:'hangzhou',style:'简约自然',sensitivity:0}}),env);const garment=(await(await app.fetch(request('/api/garments',{method:'POST',body:upload()}),env)).json()).garment;return {app,env,garment}}
async function data(app,env,id){const b=await app.fetch(request('/api/fit/body',{method:'PUT',json:{values:body,expectedRevision:0}}),env);assert.equal(b.status,200,await b.clone().text());const c=await app.fetch(request('/api/fit/charts/'+id,{method:'PUT',json:{chart,expectedRevision:0}}),env);assert.equal(c.status,200,await c.clone().text())}
async function job(app,env,id,extra={}){return app.fetch(request('/api/fit/jobs',{method:'POST',json:{garmentId:id,sizeLabel:'M',consent:true,requestKey:crypto.randomUUID(),...extra}}),env)}
test('custom measurements persist with units and derived figures, while optional data remains blank',async()=>{
  const {app,env}=await setup();
  const measurements={...body,underbust:'79.50',abdomen:86,armLength:55,legLength:85,
    outseam:103,waistLevel:'自然腰最细处',leftThigh:53,rightThigh:58,hipWidth:34,
    weight:65,bodyFat:22.8,sex:'其他',age:31,shoeSize:'CN 245',basalMetabolic:1400};
  const saved=await app.fetch(request('/api/fit/body',{method:'PUT',json:{values:measurements,expectedRevision:0}}),env);
  assert.equal(saved.status,200,await saved.clone().text());
  const result=await saved.json();
  assert.equal(result.values.underbust,79.5);
  assert.equal(result.values.forearm,null);
  assert.equal(result.values.waistLevel,'自然腰最细处');
  assert.equal(result.values.basalMetabolic,1400);
  assert.deepEqual(result.statistics.find(stat=>stat.label==='BMI'),{label:'BMI',value:22.49,unit:'kg/m²'});
  assert.equal(result.statistics.find(stat=>stat.label==='腰臀比').value,0.76);
  const fields=result.groups.flatMap(group=>group.fields);
  assert.equal(fields.find(field=>field.key==='underbust').model,true);
  assert.equal(fields.find(field=>field.key==='bodyFat').unit,'%');
  const other=await app.fetch(request('/api/fit/body',{user:'bob'}),env);
  assert.equal((await other.json()).values,null);
});

test('new model jobs pass only geometry inputs to a worker that supports expanded measurements',async()=>{
  const {app,env,garment}=await setup();
  await data(app,env,garment.id);
  const update=await app.fetch(request('/api/fit/body',{method:'PUT',json:{expectedRevision:1,
    values:{...body,underbust:81,thigh:55,weight:62,age:26,bodyFat:20,shoeSize:'EU 39'}}}),env);
  assert.equal(update.status,200,await update.clone().text());
  const queued=await job(app,env,garment.id);
  assert.equal(queued.status,201,await queued.clone().text());
  const record=(await queued.json()).job;
  assert.equal(record.options.measurementVersion,2);
  assert.deepEqual(record.options.body,{height:170,chest:92,waist:74,hip:98,shoulder:40,inseam:76,underbust:81,thigh:55});
  env.LOCAL_GPU_AGENT_KEY='test-only-extended-measurements-worker';
  env.LOCAL_GPU_OWNER_ID='alice';
  const agent=(path,headers={},data={})=>new Request('https://weatherfit.test/api/modeling/agent/'+path,{
    method:'POST',headers:{Authorization:'Bearer '+env.LOCAL_GPU_AGENT_KEY,'Content-Type':'application/json',...headers},
    body:JSON.stringify(data)
  });
  assert.equal((await app.fetch(agent('heartbeat',{},{
    engine:'test reference worker',deviceName:'CPU',ready:true
  }),env)).status,200);
  assert.equal((await (await app.fetch(agent('claim'),env)).json()).job,null);
  const claim=(await (await app.fetch(agent('claim',{'X-WeatherFit-Measurements':'2'}),env)).json()).job;
  assert.equal(claim.id,record.id);
  assert.deepEqual(claim.options.body,record.options.body);
});

test('custom body data rejects inconsistent landmarks and invalid units',()=>{
  assert.throws(()=>validateBodyMeasurements({...body,hipWidth:50}),/臀围/);
  assert.throws(()=>validateBodyMeasurements({...body,legLength:75}),/腿长/);
  assert.throws(()=>validateBodyMeasurements({...body,legLength:92,outseam:90}),/腰线/);
  assert.throws(()=>validateBodyMeasurements({...body,armLength:98}),/臂长/);
  assert.throws(()=>validateBodyMeasurements({...body,footLength:15,footWidth:16}),/脚长/);
  assert.throws(()=>validateBodyMeasurements({...body,weight:800}),/kg/);
  assert.throws(()=>validateBodyMeasurements({...body,age:20.5}),/整数/);
  assert.throws(()=>validateBodyMeasurements({...body,waistLevel:'unknown'}),/腰围测点/);
});
test('measurement inputs validate units and ranges; blank data remains missing, never zero or inferred',()=>{assert.equal(validateBodyMeasurements({height:''}).height,null);assert.throws(()=>validateBodyMeasurements({height:true}),/身高/);assert.throws(()=>validateBodyMeasurements({height:170,inseam:115}),/不一致/);assert.throws(()=>validateBodyMeasurements({ease:{chest:[12,4]}}),/下限/);assert.throws(()=>validateSizeChart({...chart,sizes:[{label:'M'},{label:'M'}]}),/重复/);assert.throws(()=>validateSizeChart({...chart,basis:'body-size-chart'}),/成衣/)});
test('flat widths become full circumference exactly once, shoulder/length stay unchanged',()=>{const c=validateSizeChart({...chart,basis:'flat-width',sizes:[{label:'M',chest:50,waist:40,hip:52,shoulder:41,length:66}]});assert.deepEqual(normalizedSize(c,c.sizes[0]),{label:'M',chest:100,waist:80,hip:104,shoulder:41,length:66,sleeve:null,inseam:null});assert.equal(c.sizes[0].chest,50)});
test('fit recommendation accounts for actual measurements, custom ease and uncertainty',()=>{const b=validateBodyMeasurements(body),c=validateSizeChart(chart),result=evaluateFit(b,c);assert.equal(result.recommendedSize,'M');assert.equal(result.sizes[1].status,'within');assert.equal(result.sizes[1].dimensions[0].delta,8);assert.deepEqual(result.sizes[1].dimensions[0].interval,[6,10]);assert.equal(result.sizes[2].status,'outside');const larger=evaluateFit(validateBodyMeasurements({...body,chest:108}),c);assert.equal(larger.recommendedSize,null);assert.notEqual(larger.sizes[1].status,'within')});
test('incomplete, elastic-negative and uncertainty-boundary cases cannot claim guaranteed fit',()=>{const partial=validateBodyMeasurements({...body,waist:null}),c=validateSizeChart(chart);assert.equal(evaluateFit(partial,c).recommendedSize,null);assert.equal(evaluateFit(partial,c).sizes[1].status,'insufficient');const elastic=validateSizeChart({...chart,fabric:'stretch',sizes:[{label:'X',chest:85,waist:70,shoulder:41,length:66}]});assert.equal(evaluateFit(validateBodyMeasurements(body),elastic).sizes[0].status,'stretch-unknown');const boundary=validateSizeChart({...chart,sizes:[{label:'M',chest:96,waist:80,shoulder:41,length:66}]});assert.equal(evaluateFit(validateBodyMeasurements(body),boundary).sizes[0].status,'borderline')});
test('body and chart records persist to another client and reject cross-account access and stale edits',async()=>{const {app,env,garment:g}=await setup();await data(app,env,g.id);const other=createApp();assert.equal((await(await other.fetch(request('/api/fit/body'),env)).json()).values.height,170);assert.equal((await(await other.fetch(request('/api/fit/body',{user:'bob'}),env)).json()).values,null);assert.equal((await other.fetch(request('/api/fit/charts/'+g.id,{user:'bob'}),env)).status,404);assert.equal((await app.fetch(request('/api/fit/body',{method:'PUT',json:{values:body,expectedRevision:0}}),env)).status,409);assert.equal((await app.fetch(request('/api/fit/charts/'+g.id,{method:'PUT',json:{chart,expectedRevision:0}}),env)).status,409);assert.equal((await app.fetch(request('/api/fit/body',{method:'PUT',origin:'https://evil.test',json:{values:body,expectedRevision:1}}),env)).status,403);const updated=await app.fetch(request('/api/fit/body',{method:'PUT',json:{values:{...body,waist:76},expectedRevision:1}}),env);assert.equal((await updated.json()).revision,2);assert.equal((await app.fetch(request('/api/fit/body',{method:'PUT',json:{values:body,expectedRevision:1}}),env)).status,409)});
test('evaluation uses saved owned records; no chart/body yields actionable failure',async()=>{const {app,env,garment:g}=await setup();assert.equal((await app.fetch(request('/api/fit/evaluate',{method:'POST',json:{garmentId:g.id}}),env)).status,409);await data(app,env,g.id);const result=await(await app.fetch(request('/api/fit/evaluate',{method:'POST',json:{garmentId:g.id,body:{chest:1}}}),env)).json();assert.equal(result.result.recommendedSize,'M');assert.equal((await app.fetch(request('/api/fit/evaluate',{user:'bob',method:'POST',json:{garmentId:g.id}}),env)).status,404)});
test('dressing jobs snapshot measurements/size, are idempotent, and disclose stale results',async()=>{const {app,env,garment:g}=await setup();await data(app,env,g.id);const key=crypto.randomUUID(),r=await job(app,env,g.id,{requestKey:key});assert.equal(r.status,201,await r.clone().text());const j=(await r.json()).job;assert.equal(j.options.task,'measured-dressing-v1');assert.equal(j.options.body.chest,92);assert.equal(j.options.size.chest,100);assert.equal(j.options.fit.status,'within');assert.equal((await(await job(app,env,g.id,{requestKey:key})).json()).job.id,j.id);await app.fetch(request('/api/fit/body',{method:'PUT',json:{values:{...body,chest:99},expectedRevision:1}}),env);const jobs=(await(await app.fetch(request('/api/fit/jobs'),env)).json()).jobs;assert.equal(jobs[0].stale,true);assert.equal(jobs[0].options.body.chest,92);assert.equal((await(await app.fetch(request('/api/fit/jobs',{user:'bob'}),env)).json()).jobs.length,0);assert.equal((await app.fetch(request(j.input,{user:'bob'}),env)).status,404)});
test('missing 3D dimensions and unconfirmed processing create no task or image copy',async()=>{const {app,env,garment:g}=await setup();await data(app,env,g.id);assert.equal((await job(app,env,g.id,{consent:false})).status,400);const update={...chart,sizes:[{label:'M',chest:100,waist:80,shoulder:41}]};await app.fetch(request('/api/fit/charts/'+g.id,{method:'PUT',json:{chart:update,expectedRevision:1}}),env);assert.equal((await job(app,env,g.id)).status,409);assert.equal(env.BUCKET.files.size,1)});
test('deleting body dimensions removes derived dressing jobs/photos while preserving wardrobe and ordinary 3D jobs',async()=>{const {app,env,garment:g}=await setup();await data(app,env,g.id);await job(app,env,g.id);assert.equal(env.BUCKET.files.size,2);await app.fetch(request('/api/fit/body',{method:'DELETE'}),env);assert.equal(env.BUCKET.files.size,1);assert.equal((await(await app.fetch(request('/api/fit/jobs'),env)).json()).jobs.length,0);assert.equal((await(await app.fetch(request('/api/garments'),env)).json()).garments.length,1);assert.equal((await(await app.fetch(request('/api/fit/charts'),env)).json()).charts.length,1)});
test('garment deletion removes its chart and queued dressing results atomically by ownership',async()=>{const {app,env,garment:g}=await setup();await data(app,env,g.id);await job(app,env,g.id);await app.fetch(request('/api/garments/'+g.id,{method:'DELETE'}),env);assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM garment_size_charts').first()).n,0);assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM model_jobs').first()).n,0);assert.equal(env.BUCKET.files.size,0)});


test('malformed fit requests fail with actionable 400 errors without touching the queue',async()=>{const {app,env}=await setup();assert.equal((await app.fetch(request('/api/fit/evaluate',{method:'POST',json:{}}),env)).status,400);assert.equal((await app.fetch(request('/api/fit/evaluate',{method:'POST',json:[]}),env)).status,400);assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM model_jobs').first()).n,0)});
test('comparison and dressing reject a stale client revision before spending local compute',async()=>{const {app,env,garment:g}=await setup();await data(app,env,g.id);await app.fetch(request('/api/fit/body',{method:'PUT',json:{values:{...body,chest:99},expectedRevision:1}}),env);assert.equal((await app.fetch(request('/api/fit/evaluate',{method:'POST',json:{garmentId:g.id,expectedBodyRevision:1,expectedChartRevision:1}}),env)).status,409);assert.equal((await job(app,env,g.id,{expectedBodyRevision:1,expectedChartRevision:1})).status,409);assert.equal(env.BUCKET.files.size,1)});
