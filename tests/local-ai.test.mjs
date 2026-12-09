import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../worker/index.js';
import {makeDB,makeBucket,request,upload,png,transparentPNG,weatherFixture} from './helpers.mjs';
const profile={displayName:'本机测试',city:'hangzhou',style:'简约自然',sensitivity:0};
const analysis={isGarment:true,name:'蓝上衣',category:'上装',color:'蓝色',warmth:1,style:'百搭',fit:'宽松',confidence:0.8,notes:'视觉估计'};
async function setup(){let paid=0;const env={DB:makeDB(),BUCKET:makeBucket(),AI_PROVIDER:'local',LOCAL_GPU_AGENT_KEY:'test-device-key',LOCAL_GPU_OWNER_ID:'alice',OPENAI_API_KEY:'must-never-be-used'};const app=createApp({},async url=>{if(url.includes('open-meteo.com'))return Response.json(weatherFixture(14));paid++;throw Error('Paid provider forbidden')});const c={env,app,paid:()=>paid};for(const user of ['alice','bob'])await userCall(c,'/api/profile',{user,method:'POST',json:profile});await agent(c,'heartbeat',{engine:'test-local',deviceName:'test-GPU',ready:true,aiCapabilities:['cutout','analyze','advice','tryon']});return c}
const userCall=(c,path,options={})=>c.app.fetch(request(path,options),c.env);
function agent(c,path,json={},lease=null,raw=null){const headers={Authorization:'Bearer '+c.env.LOCAL_GPU_AGENT_KEY};if(lease)headers['X-WeatherFit-Lease']=lease;if(!raw)headers['Content-Type']='application/json';return c.app.fetch(new Request('https://weatherfit.test/api/modeling/agent/'+path,{method:'POST',headers,body:raw||JSON.stringify(json)}),c.env)}
async function garment(c){return (await(await userCall(c,'/api/garments',{method:'POST',body:upload()})).json()).garment}
async function create(c,kind,ids=[],photo=false){const data={kind,garmentIds:ids,consent:true,idempotencyKey:crypto.randomUUID()};let options={method:'POST',json:data};if(photo){const form=new FormData();form.set('request',JSON.stringify(data));form.set('image',new Blob([png],{type:'image/png'}),'photo.png');options={method:'POST',body:form}}const response=await userCall(c,'/api/ai/jobs',options);assert.equal(response.status,201,await response.clone().text());return (await response.json()).job}
const claim=async c=>(await(await agent(c,'ai/claim')).json()).job;
const complete=(c,j,value,raw=null)=>agent(c,`ai/jobs/${j.id}/complete`,value,j.leaseToken,raw);

test('product screenshot can be analyzed and classified, but a separate photo is required for saving and try-on',async()=>{
  const c=await setup(),body=new FormData();
  body.set('url','https://item.jd.com/100403085892.html');
  body.set('capture',new Blob([png],{type:'image/png'}),'capture.png');
  body.set('text','条纹衬衫 ¥139.00 S / M / L');
  const response=await userCall(c,'/api/imports',{method:'POST',body});
  assert.equal(response.status,201);
  const {import:draft}=await response.json();
  const root='/api/imports/'+draft.id;
  assert.equal(draft.images.length,0);
  assert.equal((await userCall(c,draft.capture.url,{user:'bob'})).status,404);
  assert.equal((await submitProductTryon(c,draft)).status,404);

  const createAnalysis=(user,consent=true)=>userCall(c,'/api/ai/jobs',{method:'POST',user,json:{kind:'analyze',consent,idempotencyKey:crypto.randomUUID(),productAnalysis:{importId:draft.id,imageIndex:draft.capture.index}}});
  assert.equal((await createAnalysis('alice',false)).status,400);
  await c.env.DB.prepare('INSERT INTO local_model_agents(user_id,engine,device_name,ready,last_seen,detail,ai_capabilities_json) VALUES(?,?,?,?,?,?,?)')
    .bind('bob','fake','test',1,Date.now(),'test','["analyze"]').run();
  assert.equal((await createAnalysis('bob')).status,404);
  const submitted=await createAnalysis('alice');
  assert.equal(submitted.status,201,await submitted.clone().text());
  const {job}=await submitted.json(),claimed=await claim(c);
  assert.equal(claimed.id,job.id);
  assert.deepEqual(claimed.context.productAnalysis,{capture:true,text:'条纹衬衫 ¥139.00 S / M / L'});
  assert.equal(c.env.BUCKET.files.size,2);
  const productInfo={title:'条纹衬衫',brand:'',priceText:'¥139.00',sizeText:'S / M / L'};
  assert.equal((await complete(c,claimed,{...analysis,productInfo})).status,200);
  assert.equal(c.env.BUCKET.files.size,1);
  const adopted=await userCall(c,root+'/apply-analysis',{method:'POST',json:{jobId:job.id}});
  assert.equal(adopted.status,200,await adopted.clone().text());
  const {import:updated}=await adopted.json();
  assert.equal(updated.product.recognized.category,'上装');
  const save={name:analysis.name,color:analysis.color,category:analysis.category,style:analysis.style,warmth:2,owned:false,imageIndex:0};
  assert.equal((await userCall(c,root+'/commit',{method:'POST',json:save})).status,400);

  const photo=new FormData();
  photo.set('image',new Blob([transparentPNG],{type:'image/png'}),'garment.png');
  const attached=await userCall(c,root+'/photo',{method:'POST',body:photo});
  assert.equal(attached.status,200);
  save.imageIndex=(await attached.json()).import.images[0].index;
  assert.notEqual(save.imageIndex,draft.capture.index);
  const saved=await userCall(c,root+'/commit',{method:'POST',json:save});
  assert.equal(saved.status,201);
  const {garment}=await saved.json();
  assert.equal(garment.source.displayPrice,'¥139.00');
  assert.equal(garment.source.price,null);
  assert.equal(garment.source.title,'条纹衬衫');
  assert.equal(c.env.BUCKET.files.size,1);
  assert.equal(c.paid(),0);
});

async function productDraftForTryon(c,user='alice'){
  const body=new FormData();
  body.set('url','https://www.uniqlo.com/test-product');
  body.set('title','浅色测试外套');
  body.set('image',new Blob([transparentPNG],{type:'image/png'}),'product.png');
  const response=await userCall(c,'/api/imports',{user,method:'POST',body});
  assert.equal(response.status,201);
  return (await response.json()).import;
}

function submitProductTryon(c,product,overrides={}){
  const form=new FormData();
  form.set('request',JSON.stringify({kind:'tryon',consent:true,idempotencyKey:crypto.randomUUID(),
    product:{importId:product.id,imageIndex:0,category:'外套'},...overrides}));
  form.set('image',new Blob([png],{type:'image/png'}),'person.png');
  return userCall(c,'/api/ai/jobs',{method:'POST',body:form});
}

test('a product can be tried on without entering the wardrobe and survives deletion of its draft',async()=>{
  const c=await setup(),draft=await productDraftForTryon(c);
  const response=await submitProductTryon(c,draft);
  assert.equal(response.status,201,await response.clone().text());
  const {job}=await response.json();
  assert.equal(job.product.title,'浅色测试外套');
  assert.deepEqual(job.garmentIds,[]);
  assert.equal((await userCall(c,`/api/imports/${draft.id}`,{method:'DELETE'})).status,200);
  const claimed=await claim(c);
  assert.equal(claimed.id,job.id);
  assert.equal(claimed.context.category,'外套');
  const images=[];
  for(const path of claimed.images){
    const r=await c.app.fetch(new Request('https://weatherfit.test'+path,{headers:{
      Authorization:'Bearer '+c.env.LOCAL_GPU_AGENT_KEY,'X-WeatherFit-Lease':claimed.leaseToken
    }}),c.env);
    assert.equal(r.status,200);
    images.push(Buffer.from(await r.arrayBuffer()));
  }
  assert.deepEqual(images,[png,transparentPNG]);
  assert.equal((await complete(c,claimed,{},png)).status,200);
  assert.deepEqual((await(await userCall(c,'/api/garments')).json()).garments,[]);
  assert.deepEqual([...c.env.BUCKET.files.keys()].map(x=>x.split('/')[0]),['ai-results']);
  assert.equal((await userCall(c,`/api/ai/jobs/${job.id}/image`,{user:'bob'})).status,404);
  assert.equal(c.paid(),0);
});

test('product try-on rejects foreign, expired, invalid-index and unsupported-category drafts',async()=>{
  const c=await setup(),foreign=await productDraftForTryon(c,'bob'),own=await productDraftForTryon(c);
  assert.equal((await submitProductTryon(c,foreign)).status,404);
  assert.equal((await submitProductTryon(c,own,{consent:false})).status,400);
  assert.equal((await submitProductTryon(c,own,{product:{importId:own.id,imageIndex:1,category:'外套'}})).status,404);
  assert.equal((await submitProductTryon(c,own,{product:{importId:own.id,imageIndex:0,category:'鞋履'}})).status,400);
  await c.env.DB.prepare('UPDATE product_imports SET expires_at=1 WHERE id=?').bind(own.id).run();
  assert.equal((await submitProductTryon(c,own)).status,404);
  assert.ok([...c.env.BUCKET.files.keys()].every(key=>key.startsWith('product-imports/')));
});

test('cancel and failure remove both temporary photos while keeping the import draft',async()=>{
  const c=await setup(),draft=await productDraftForTryon(c);
  const submitted=(await(await submitProductTryon(c,draft)).json()).job;
  const lease=await claim(c);
  assert.equal((await userCall(c,`/api/ai/jobs/${submitted.id}/cancel`,{method:'POST'})).status,200);
  assert.equal((await complete(c,lease,{},png)).status,409);
  await submitProductTryon(c,draft);
  const retried=await claim(c);
  assert.equal((await agent(c,`ai/jobs/${retried.id}/fail`,{},retried.leaseToken)).status,200);
  assert.equal(c.env.BUCKET.files.size,1);
  assert.ok([...c.env.BUCKET.files.keys()][0].startsWith('product-imports/'));
});

test('owner feedback persists, is editable, and reaches the next local advice claim',async()=>{
  const c=await setup(),g=await garment(c);
  const first=await create(c,'advice'),lease=await claim(c);
  await complete(c,lease,{summary:'参考',outfits:[{title:'日常',garmentIds:[g.id],reason:'留出腰线',stylingTips:[]}],personalTips:[]});
  const {job}=await(await userCall(c,`/api/ai/jobs/${first.id}`)).json();
  const path=`/api/ai/feedback/${job.id}/${job.result.outfits[0].id}`;
  const feedback={reaction:'dislike',dimensions:['配色','场景'],reason:'白色组合不适合通勤'};
  assert.equal((await userCall(c,path,{user:'bob',method:'PUT',json:feedback})).status,404);
  assert.equal((await userCall(c,path,{method:'PUT',json:feedback})).status,200);
  assert.equal((await userCall(c,path,{method:'PUT',json:{...feedback,reason:'只想在周末穿'}})).status,200);
  assert.deepEqual((await(await userCall(c,'/api/ai/feedback',{user:'bob'})).json()).feedback,[]);
  const saved=(await(await userCall(c,'/api/ai/feedback')).json()).feedback;
  assert.equal(saved.length,1);
  assert.equal(saved[0].reason,'只想在周末穿');
  await create(c,'advice');
  const revised=await claim(c);
  assert.deepEqual(revised.context.feedback[0].dimensions,['配色','场景']);
  assert.equal(revised.context.feedback[0].reason,'只想在周末穿');
  assert.equal(revised.context.feedback[0].items[0].color,'白色');
  assert.equal((await userCall(c,path,{method:'DELETE'})).status,200);
  assert.deepEqual((await(await userCall(c,'/api/ai/feedback')).json()).feedback,[]);
});

test('cancel revokes a running lease, cleans its input, and blocks late writeback',async()=>{
  const c=await setup(),job=await create(c,'analyze',[],true),j=await claim(c);
  const path=`/api/ai/jobs/${job.id}/cancel`;
  assert.equal((await userCall(c,path,{user:'bob',method:'POST'})).status,404);
  const {job:cancelled}=await(await userCall(c,path,{method:'POST'})).json();
  assert.equal(cancelled.status,'cancelled');
  assert.equal((await complete(c,j,analysis)).status,409);
  assert.equal(c.env.BUCKET.files.size,0);
  const beat=await(await agent(c,'heartbeat',{engine:'test',deviceName:'GPU',ready:true,aiJobId:j.id,leaseToken:j.leaseToken})).json();
  assert.equal(beat.leaseActive,false);
});

test('failed stored-garment task can requeue, while failed upload needs a fresh photo',async()=>{
  const c=await setup(),g=await garment(c);
  const stored=await create(c,'cutout',[g.id]);
  let j=await claim(c);
  await agent(c,`ai/jobs/${j.id}/fail`,{},j.leaseToken);
  assert.equal((await userCall(c,`/api/ai/jobs/${stored.id}/retry`,{method:'POST'})).status,200);
  j=await claim(c);
  assert.equal(j.id,stored.id);
  await complete(c,j,{},transparentPNG);
  const uploaded=await create(c,'analyze',[],true);
  j=await claim(c);
  await agent(c,`ai/jobs/${j.id}/fail`,{},j.leaseToken);
  const response=await userCall(c,`/api/ai/jobs/${uploaded.id}/retry`,{method:'POST'});
  assert.equal(response.status,409);
  assert.equal((await response.json()).code,'PHOTO_REQUIRED');
});

test('Sol is an owner opt-in for recognition and advice while the default remains local',async()=>{
  const c=await setup(),g=await garment(c),requests=[];
  c.app=createApp({},async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    requests.push(JSON.parse(options.body));
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(analysis)}]}]});
  });
  const submit=(user='alice')=>userCall(c,'/api/ai/jobs',{user,method:'POST',json:{
    kind:'analyze',garmentIds:[g.id],provider:'openai',consent:true,idempotencyKey:crypto.randomUUID()
  }});
  assert.equal((await submit()).status,503);
  c.env.OPENAI_ASSIST_ENABLED='1';
  assert.equal((await submit('bob')).status,503);
  assert.equal((await create(c,'analyze',[g.id])).provider,'local');
  const {job}=await(await submit()).json();
  const result=await(await userCall(c,`/api/ai/jobs/${job.id}/run`,{method:'POST'})).json();
  assert.equal(result.job.status,'succeeded');
  assert.equal(requests.length,1);
  assert.equal(requests[0].model,'gpt-6.2-sol');
  assert.equal(requests[0].store,false);
});

test('local mode never calls OpenAI, including old cloud jobs and preflight',async()=>{const c=await setup(),g=await garment(c),job=await create(c,'cutout',[g.id]);const run=await userCall(c,`/api/ai/jobs/${job.id}/run`,{method:'POST'});assert.equal((await run.json()).job.status,'queued');await agent(c,'ai-preflight');await c.env.DB.prepare("UPDATE ai_jobs SET provider='openai' WHERE id=?").bind(job.id).run();assert.equal((await userCall(c,`/api/ai/jobs/${job.id}/run`,{method:'POST'})).status,409);assert.equal(c.paid(),0)});
test('verified kinds and paired account control which features can start',async()=>{const c=await setup();await agent(c,'heartbeat',{engine:'test',deviceName:'test',ready:true,aiCapabilities:['cutout']});const cap=await(await userCall(c,'/api/ai/capabilities')).json();assert.deepEqual(cap.availableKinds,['cutout']);assert.equal(cap.maxTryonGarments,1);assert.equal((await(await userCall(c,'/api/ai/capabilities',{user:'bob'})).json()).configured,false);const r=await userCall(c,'/api/ai/jobs',{method:'POST',json:{kind:'advice',consent:true,idempotencyKey:crypto.randomUUID()}});assert.equal(r.status,503)});
test('local analysis validates JSON and clears temporary photo after completion',async()=>{const c=await setup(),created=await create(c,'analyze',[],true),j=await claim(c);assert.equal(j.id,created.id);assert.equal(j.images.length,1);assert.equal((await complete(c,j,analysis)).status,200);const row=await c.env.DB.prepare('SELECT * FROM ai_jobs WHERE id=?').bind(j.id).first();assert.equal(row.status,'succeeded');assert.equal(row.input_key,null);assert.equal(row.local_snapshot_json,null);assert.equal(c.env.BUCKET.files.size,0)});
test('bad leases, unpaired agents and another account cannot read or complete local work',async()=>{const c=await setup();await create(c,'analyze',[],true);const j=await claim(c);assert.equal((await complete(c,{...j,leaseToken:'wrong'},analysis)).status,409);assert.equal((await userCall(c,`/api/ai/jobs/${j.id}`,{user:'bob'})).status,404);const response=await c.app.fetch(new Request('https://weatherfit.test'+j.images[0],{headers:{Authorization:'Bearer wrong'}}),c.env);assert.equal(response.status,401);assert.equal((await complete(c,j,{...analysis,category:'invented'})).status,400)});
test('GPU lease serializes both AI claims and three-dimensional model claims',async()=>{const c=await setup(),g=await garment(c);await create(c,'cutout',[g.id]);await create(c,'analyze',[g.id]);const jobs=await Promise.all([claim(c),claim(c)]);assert.equal(jobs.filter(Boolean).length,1);const now=new Date().toISOString();await c.env.DB.prepare("INSERT INTO model_jobs(id,user_id,kind,title,status,options_json,created_at,updated_at,request_key) VALUES(?,?,'garment',?,'queued','{}',?,?,?)").bind(crypto.randomUUID(),'alice','queued',now,now,crypto.randomUUID()).run();assert.equal((await(await agent(c,'claim')).json()).job,null);const j=jobs.find(Boolean);await complete(c,j,{},transparentPNG);assert.ok(await claim(c))});
test('opaque cutouts are rejected, valid transparent result remains private and adoptable',async()=>{const c=await setup(),g=await garment(c);await create(c,'cutout',[g.id]);const j=await claim(c);assert.equal((await complete(c,j,{},png)).status,422);assert.equal((await complete(c,j,{},transparentPNG)).status,200);assert.equal((await userCall(c,`/api/ai/jobs/${j.id}/image`,{user:'bob'})).status,404);assert.equal((await userCall(c,`/api/ai/jobs/${j.id}/apply`,{method:'POST',json:{garmentId:g.id}})).status,200)});
test('deleting a running garment prevents result resurrection and removes private inputs',async()=>{const c=await setup(),g=await garment(c);await create(c,'cutout',[g.id]);const j=await claim(c);await userCall(c,`/api/garments/${g.id}`,{method:'DELETE'});assert.equal((await complete(c,j,{},transparentPNG)).status,409);assert.equal(c.env.BUCKET.files.size,0)});
test('advice snapshot uses fresh weather and confirmed preferences, rejects invented IDs',async()=>{const c=await setup(),g=await garment(c);await userCall(c,'/api/ai/preferences',{method:'PUT',json:{height:164,fit:'宽松',goals:['显高']}});await create(c,'advice');const j=await claim(c);assert.equal(j.context.weather.temperature,14);assert.equal(j.context.preferences.height,164);assert.equal(j.context.wardrobe[0].id,g.id);assert.deepEqual(j.images,[]);const value={summary:'高腰参考',outfits:[{title:'日常',garmentIds:['fake'],reason:'留出腰线',stylingTips:[]}],personalTips:[]};assert.equal((await complete(c,j,value)).status,409);value.outfits[0].garmentIds=[g.id];assert.equal((await complete(c,j,value)).status,200);assert.equal(c.paid(),0)});
test('local try-on enforces one supported garment and removes original person photo',async()=>{const c=await setup(),g=await garment(c);await create(c,'tryon',[g.id],true);const j=await claim(c);assert.equal(j.images.length,2);assert.equal(j.context.category,'上装');assert.equal((await complete(c,j,{},png)).status,200);assert.equal([...c.env.BUCKET.files.keys()].some(k=>k.startsWith('ai-inputs/')),false)});
test('try-on reads an adopted cutout without silently segmenting the original again',async()=>{const c=await setup(),g=await garment(c);await c.env.BUCKET.put('confirmed-cutout',transparentPNG,{httpMetadata:{contentType:'image/png'}});await c.env.DB.prepare('UPDATE garments SET cutout_key=? WHERE id=?').bind('confirmed-cutout',g.id).run();await create(c,'tryon',[g.id],true);const j=await claim(c);const response=await c.app.fetch(new Request('https://weatherfit.test'+j.images[1],{headers:{Authorization:'Bearer '+c.env.LOCAL_GPU_AGENT_KEY,'X-WeatherFit-Lease':j.leaseToken}}),c.env);assert.equal(response.status,200);assert.deepEqual(new Uint8Array(await response.arrayBuffer()),new Uint8Array(transparentPNG))});
test('returning agent expires old queued photos instead of generating them late',async()=>{const c=await setup();const j=await create(c,'analyze',[],true);await c.env.DB.prepare('UPDATE ai_jobs SET created_at=? WHERE id=?').bind('2020-01-01T00:00:00.000Z',j.id).run();assert.equal(await claim(c),null);const row=await c.env.DB.prepare('SELECT status,input_key FROM ai_jobs WHERE id=?').bind(j.id).first();assert.equal(row.status,'failed');assert.equal(row.input_key,null);assert.equal(c.env.BUCKET.files.size,0)});
test('expired local lease fails without retrying and cleans temporary input',async()=>{const c=await setup();const job=await create(c,'analyze',[],true);await claim(c);await c.env.DB.prepare('UPDATE ai_jobs SET lease_until=1 WHERE id=?').bind(job.id).run();const jobs=(await(await userCall(c,'/api/ai/jobs')).json()).jobs;assert.equal(jobs[0].status,'failed');assert.equal(c.env.BUCKET.files.size,0);assert.equal(c.paid(),0)});
test('owner device can recover a consented cutout twice; ordinary visitors cannot',async()=>{const c=await setup(),g=await garment(c),job=await create(c,'cutout',[g.id]);for(let i=0;i<3;i++){const j=await claim(c);assert.ok(j);await agent(c,`ai/jobs/${j.id}/fail`,{},j.leaseToken);if(i===0)assert.equal((await userCall(c,`/api/modeling/agent/ai/jobs/${job.id}/retry`,{user:'bob',method:'POST',json:{}})).status,401);assert.equal((await agent(c,`ai/jobs/${job.id}/retry`)).status,i<2?200:429)}assert.equal(c.paid(),0)});
test('deleted person photos cannot be recovered or accidentally regenerated',async()=>{const c=await setup(),g=await garment(c);await create(c,'tryon',[g.id],true);const j=await claim(c);await agent(c,`ai/jobs/${j.id}/fail`,{},j.leaseToken);assert.equal((await agent(c,`ai/jobs/${j.id}/retry`)).status,409);assert.equal([...c.env.BUCKET.files.keys()].some(k=>k.startsWith('ai-inputs/')),false);const status=await c.app.fetch(new Request(`https://weatherfit.test/api/modeling/agent/ai/jobs/${j.id}/status`,{headers:{Authorization:'Bearer '+c.env.LOCAL_GPU_AGENT_KEY}}),c.env);assert.deepEqual(Object.keys(await status.json()).sort(),['stage','status'])});
