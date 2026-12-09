import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../worker/index.js';
import {validateModelGLB} from '../worker/modeling.js';
import {makeDB,makeBucket,request,png,upload} from './helpers.mjs';

// A real binary triangle for parser and persistence tests, never presented as AI output.
function glb(edit=()=>{},extra=0){const binary=Buffer.alloc(36+extra);[0,0,0,1,0,0,0,1,0].forEach((v,i)=>binary.writeFloatLE(v,i*4));const data={asset:{version:'2.0'},buffers:[{byteLength:binary.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],nodes:[{mesh:0}],scenes:[{nodes:[0]}],scene:0};edit(data,binary);let json=Buffer.from(JSON.stringify(data));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);const head=Buffer.alloc(20);head.writeUInt32LE(0x46546c67);head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+binary.length,8);head.writeUInt32LE(json.length,12);head.writeUInt32LE(0x4e4f534a,16);const bin=Buffer.alloc(8);bin.writeUInt32LE(binary.length);bin.writeUInt32LE(0x004e4942,4);return Buffer.concat([head,json,bin,binary])}
async function setup(){const app=createApp(),env={DB:makeDB(),BUCKET:makeBucket(),LOCAL_GPU_AGENT_KEY:'test-device-secret-not-a-real-key',LOCAL_GPU_OWNER_ID:'alice'};for(const user of ['alice','bob'])assert.equal((await app.fetch(request('/api/profile',{user,method:'POST',json:{displayName:user,city:'hangzhou',style:'简约自然',sensitivity:0}}),env)).status,200);return {app,env}}
function photo(fields={}){const f=new FormData();f.set('request',JSON.stringify({kind:'avatar',title:'我的模型',consent:true,requestKey:crypto.randomUUID(),quality:'preview',...fields}));f.set('image',new Blob([png],{type:'image/png'}),'photo.png');return f}
async function create(app,env,fields={},user='alice'){const r=await app.fetch(request('/api/modeling/jobs',{method:'POST',user,body:photo(fields)}),env);assert.equal(r.status,201,await r.clone().text());return (await r.json()).job}
function agent(path,{json={},body,lease,key='test-device-secret-not-a-real-key',method='POST'}={}){const headers={Authorization:'Bearer '+key};if(lease)headers['X-WeatherFit-Lease']=lease;if(body===undefined&&method==='POST'){headers['Content-Type']='application/json';body=JSON.stringify(json)}return new Request('https://weatherfit.test/api/modeling/agent/'+path,{method,headers,body})}
async function ready(app,env){assert.equal((await app.fetch(agent('heartbeat',{json:{engine:'test-local-engine',deviceName:'Test CUDA GPU',ready:true}}),env)).status,200)}

test('consented Sol photo check supplies constrained quality to the local mesh worker',async()=>{
  const {env}=await setup();
  env.OPENAI_ASSIST_ENABLED='1';
  env.OPENAI_API_KEY='test-only-no-network';
  const calls=[];
  const app=createApp({},async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    calls.push(JSON.parse(options.body));
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'{"quality":"detail","notes":"边缘完整，可选细节。"}'}]}]});
  });
  assert.equal((await app.fetch(request('/api/modeling/jobs',{method:'POST',body:photo({openaiAssist:true})}),env)).status,400);
  assert.equal((await app.fetch(request('/api/modeling/jobs',{method:'POST',user:'bob',body:photo({openaiAssist:true,openaiConsent:true})}),env)).status,503);
  const queued=await create(app,env,{openaiAssist:true,openaiConsent:true});
  assert.equal(calls.length,0);
  await ready(app,env);
  const {job}=await(await app.fetch(agent('claim'),env)).json();
  assert.equal(job.id,queued.id);
  assert.equal(job.options.quality,'detail');
  assert.equal(job.options.assistance.notes,'边缘完整，可选细节。');
  assert.equal(calls[0].model,'gpt-6.2-sol');
  assert.match(calls[0].input[0].content[1].image_url,/^data:image\/png;base64,/);
  assert.equal((await app.fetch(agent(`jobs/${job.id}/complete`,{body:glb(),lease:job.leaseToken}),env)).status,200);
});

test('cancelling a three dimensional job keeps its status and revokes its input and lease',async()=>{
  const {app,env}=await setup();
  const queued=await create(app,env);
  await ready(app,env);
  const {job}=await(await app.fetch(agent('claim'),env)).json();
  const path=`/api/modeling/jobs/${queued.id}/cancel`;
  assert.equal((await app.fetch(request(path,{method:'POST',user:'bob'}),env)).status,404);
  const cancelled=(await(await app.fetch(request(path,{method:'POST'}),env)).json()).job;
  assert.equal(cancelled.status,'cancelled');
  assert.equal(cancelled.input,null);
  assert.equal((await app.fetch(agent(`jobs/${job.id}/complete`,{body:glb(),lease:job.leaseToken}),env)).status,409);
});
async function claim(app,env){return (await(await app.fetch(agent('claim'),env)).json()).job}

test('GLB parser checks actual geometry bytes, finite coordinates, and embedded resources',()=>{assert.equal(validateModelGLB(glb()).triangles,1);assert.throws(()=>validateModelGLB(glb(d=>d.buffers[0].uri='https://example.test/mesh.bin')),/内嵌/);assert.throws(()=>validateModelGLB(glb(d=>d.accessors[0].count=300)),/缓冲区/);assert.throws(()=>validateModelGLB(glb((d,b)=>b.writeFloatLE(NaN,0))),/无效数值/);assert.throws(()=>validateModelGLB(glb(d=>d.images=[{mimeType:'image/svg+xml',bufferView:0}])),/图片/);assert.throws(()=>validateModelGLB(glb().subarray(0,40)),/完整/)});
test('agent endpoints require paired token and never accept browser identity as a replacement',async()=>{const {app,env}=await setup();assert.equal((await app.fetch(request('/api/modeling/agent/claim',{method:'POST',json:{}}),env)).status,401);assert.equal((await app.fetch(agent('claim',{key:'wrong'}),env)).status,401);const noConfig={...env,LOCAL_GPU_AGENT_KEY:null};assert.equal((await app.fetch(agent('claim'),noConfig)).status,503);assert.equal((await app.fetch(request('/api/modeling/jobs',{user:null}),env)).status,401)});
test('photo consent, source ownership, image validity and origin are enforced before storing jobs',async()=>{const {app,env}=await setup();assert.equal((await app.fetch(request('/api/modeling/jobs',{method:'POST',body:photo({consent:false})}),env)).status,400);const bad=photo();bad.set('image',new Blob(['fake'],{type:'image/png'}),'fake.png');assert.equal((await app.fetch(request('/api/modeling/jobs',{method:'POST',body:bad}),env)).status,400);assert.equal((await app.fetch(request('/api/modeling/jobs',{method:'POST',body:photo(),origin:'https://evil.test'}),env)).status,403);const g=(await(await app.fetch(request('/api/garments',{user:'bob',method:'POST',body:upload()}),env)).json()).garment;assert.equal((await app.fetch(request('/api/modeling/jobs',{method:'POST',body:photo({kind:'garment',garmentId:g.id})}),env)).status,404);assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM model_jobs').first()).n,0)});
test('jobs are idempotent, scoped to the owner, and queued while the worker is offline',async()=>{const {app,env}=await setup(),key=crypto.randomUUID(),j=await create(app,env,{requestKey:key});assert.equal(j.status,'queued');const duplicate=await app.fetch(request('/api/modeling/jobs',{method:'POST',body:photo({requestKey:key})}),env);assert.equal((await duplicate.json()).job.id,j.id);const list=await(await createApp().fetch(request('/api/modeling/jobs'),env)).json();assert.equal(list.jobs[0].id,j.id);assert.equal((await app.fetch(request(j.input,{user:'bob'}),env)).status,404);assert.equal((await app.fetch(request('/api/modeling/jobs/'+j.id,{user:'bob',method:'DELETE'}),env)).status,404);assert.equal((await(await app.fetch(request('/api/modeling/jobs',{user:'bob'}),env)).json()).jobs.length,0)});
test('local worker claims one owner task, extends lease, completes real GLB and removes temporary photo',async()=>{const {app,env}=await setup(),j=await create(app,env);await create(app,env,{},'bob');await ready(app,env);const c=await claim(app,env);assert.equal(c.id,j.id);assert.equal(await claim(app,env),null);assert.equal((await app.fetch(agent(`jobs/${j.id}/input`,{method:'GET',lease:'wrong'}),env)).status,409);assert.equal((await app.fetch(agent(`jobs/${j.id}/input`,{method:'GET',lease:c.leaseToken}),env)).status,200);assert.equal((await app.fetch(agent(`jobs/${j.id}/progress`,{json:{stage:'正在推理'},lease:c.leaseToken}),env)).status,200);const done=await app.fetch(agent(`jobs/${j.id}/complete`,{body:glb(),lease:c.leaseToken}),env);assert.equal(done.status,200,await done.clone().text());const saved=(await(await app.fetch(request('/api/modeling/jobs/'+j.id),env)).json()).job;assert.equal(saved.status,'succeeded');assert.equal(saved.input,null);assert.equal(saved.report.triangles,1);assert.equal((await app.fetch(request(saved.model,{user:'bob'}),env)).status,404);const file=await createApp().fetch(request(saved.model+'?download=1'),env);assert.equal(file.headers.get('Content-Type'),'model/gltf-binary');assert.match(file.headers.get('Content-Disposition'),/attachment/);assert.deepEqual(Buffer.from(await file.arrayBuffer()),glb());assert.equal((await app.fetch(request(j.input),env)).status,404);await app.fetch(request('/api/modeling/jobs/'+j.id,{method:'DELETE'}),env);assert.equal(env.BUCKET.files.size,1,'only Bob’s pending photo remains')});
test('pause prevents claims and expired leases require an explicit retry',async()=>{const {app,env}=await setup(),j=await create(app,env);await ready(app,env);await app.fetch(request('/api/modeling/agent-control',{method:'POST',json:{paused:true}}),env);assert.equal(await claim(app,env),null);await app.fetch(request('/api/modeling/agent-control',{method:'POST',json:{paused:false}}),env);const c=await claim(app,env);await env.DB.prepare('UPDATE model_jobs SET lease_until=0 WHERE id=?').bind(j.id).run();assert.equal((await app.fetch(agent(`jobs/${j.id}/complete`,{lease:c.leaseToken,body:glb()}),env)).status,409);await app.fetch(request('/api/modeling/jobs'),env);assert.equal((await env.DB.prepare('SELECT status FROM model_jobs WHERE id=?').bind(j.id).first()).status,'failed');assert.equal(await claim(app,env),null);assert.equal((await app.fetch(request(`/api/modeling/jobs/${j.id}/retry`,{method:'POST',json:{}}),env)).status,200);assert.equal((await claim(app,env)).id,j.id)});
test('cancelling during result upload cannot resurrect a model or leave the uploaded GLB',async()=>{const {app,env}=await setup(),j=await create(app,env);await ready(app,env);const c=await claim(app,env),put=env.BUCKET.put.bind(env.BUCKET);env.BUCKET.put=async(key,...args)=>{await put(key,...args);if(key.startsWith('model-results/'))await app.fetch(request('/api/modeling/jobs/'+j.id,{method:'DELETE'}),env)};const response=await app.fetch(agent(`jobs/${j.id}/complete`,{lease:c.leaseToken,body:glb()}),env);assert.equal(response.status,409);assert.equal(env.BUCKET.files.size,0);assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM model_jobs').first()).n,0)});
test('deleting a garment cancels its associated models and preserves independent avatar jobs',async()=>{const {app,env}=await setup(),g=(await(await app.fetch(request('/api/garments',{method:'POST',body:upload()}),env)).json()).garment;const j=await create(app,env,{kind:'garment',garmentId:g.id}),avatar=await create(app,env);await ready(app,env);const c=await claim(app,env);assert.equal(c.id,j.id);await app.fetch(request('/api/garments/'+g.id,{method:'DELETE'}),env);assert.equal((await app.fetch(agent(`jobs/${j.id}/complete`,{lease:c.leaseToken,body:glb()}),env)).status,404);const jobs=(await(await app.fetch(request('/api/modeling/jobs'),env)).json()).jobs;assert.deepEqual(jobs.map(j=>j.id),[avatar.id]);assert.equal(env.BUCKET.files.size,1)});
test('queue cap and one-day expiry clean pending originals without fabricating results',async()=>{const {app,env}=await setup();for(let i=0;i<5;i++)await create(app,env);assert.equal((await app.fetch(request('/api/modeling/jobs',{method:'POST',body:photo()}),env)).status,409);await env.DB.prepare('UPDATE model_jobs SET created_at=?').bind(new Date(Date.now()-86401000).toISOString()).run();const list=await(await app.fetch(request('/api/modeling/jobs'),env)).json();assert.equal(list.jobs.length,0);assert.equal(env.BUCKET.files.size,0)});

test('360-degree uploads are leased to capable agents, persist measured coverage, and clean every source',async()=>{
  const {app,env}=await setup();
  const post=body=>app.fetch(request('/api/modeling/jobs',{method:'POST',body}),env);
  assert.equal((await post(photo({textureMode:'multi360'}))).status,400);
  const multi=photo({textureMode:'multi360'});
  multi.set('left',new Blob([png],{type:'image/png'}),'left.png');
  multi.set('back',new Blob([png],{type:'image/png'}),'back.png');
  const submitted=await post(multi);
  assert.equal(submitted.status,201);
  const {job:queued}=await submitted.json();
  assert.deepEqual(queued.options.views,['left','back']);
  assert.equal(env.BUCKET.files.size,3);
  assert.equal((await post(multi)).status,200);
  assert.equal(env.BUCKET.files.size,3);

  await ready(app,env);
  assert.equal(await claim(app,env),null);
  const legacy=await create(app,env);
  assert.equal((await claim(app,env)).id,legacy.id);
  await app.fetch(request(`/api/modeling/jobs/${legacy.id}/cancel`,{method:'POST'}),env);
  await app.fetch(agent('heartbeat',{json:{engine:'test-local-engine',deviceName:'Test CUDA GPU',ready:true,texture360:true}}),env);
  const status=await (await app.fetch(request('/api/modeling/status'),env)).json();
  assert.equal(status.agent.texture360,true);
  const job=await claim(app,env);
  assert.equal(job.id,queued.id);
  const input=(view,lease)=>app.fetch(agent(`jobs/${job.id}/input?view=${view}`,{method:'GET',lease}),env);
  assert.equal((await input('left','wrong')).status,409);
  assert.equal((await input('right',job.leaseToken)).status,404);
  assert.deepEqual(Buffer.from(await (await input('back',job.leaseToken)).arrayBuffer()),png);

  const complete=(body,coverage)=>{
    const req=agent(`jobs/${job.id}/complete`,{lease:job.leaseToken,body});
    req.headers.set('X-WeatherFit-Color-Method','texture360');
    if(coverage)req.headers.set('X-WeatherFit-Texture-Coverage',coverage);
    return app.fetch(req,env);
  };
  assert.equal((await complete(glb(),'6320,3680')).status,422);
  const textured=glb((data,binary)=>{
    data.bufferViews.push({buffer:0,byteOffset:36,byteLength:24},{buffer:0,byteOffset:60,byteLength:png.length});
    data.accessors.push({bufferView:1,componentType:5126,count:3,type:'VEC2'});
    const primitive=data.meshes[0].primitives[0];
    primitive.attributes.TEXCOORD_0=1;
    primitive.material=0;
    data.images=[{mimeType:'image/png',bufferView:2}];
    data.textures=[{source:0}];
    data.materials=[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}];
    png.copy(binary,60);
  },24+Math.ceil(png.length/4)*4);
  assert.equal((await complete(textured,'6320,3679')).status,422);
  const result=await complete(textured,'6320,3680');
  assert.equal(result.status,200);
  assert.deepEqual((await result.json()).report.textureCoverage,{real:63.2,ai:36.8,metric:'mesh-surface-area'});
  assert.equal(env.BUCKET.files.size,1);
  assert.equal((await input('left',job.leaseToken)).status,409);

  const single=await create(app,env,{textureMode:'single360'});
  assert.deepEqual(single.options.views,[]);
  const cancelled=photo({textureMode:'multi360'});
  cancelled.set('right',new Blob([png],{type:'image/png'}),'right.png');
  const pending=(await (await post(cancelled)).json()).job;
  await app.fetch(request(`/api/modeling/jobs/${pending.id}/cancel`,{method:'POST'}),env);
  assert.ok(![...env.BUCKET.files.keys()].some(key=>key.includes(pending.id)));
});


test('owner-only API preflight distinguishes missing config, API quota and transport without leaking credentials',async()=>{const {env}=await setup();let calls=0;const app=createApp({},async(url,options)=>{calls++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(JSON.parse(options.body).input,'Reply with OK.');return Response.json({error:{code:'insufficient_quota',type:'insufficient_quota',message:'must not return vendor message'}},{status:429})});const missing=await(await app.fetch(agent('ai-preflight'),env)).json();assert.equal(missing.configured,false);assert.equal(calls,0);env.OPENAI_API_KEY='test-only-not-a-real-key';const result=await(await app.fetch(agent('ai-preflight'),env)).json();assert.equal(result.httpStatus,429);assert.equal(result.errorCode,'insufficient_quota');assert.equal(JSON.stringify(result).includes(env.OPENAI_API_KEY),false);assert.equal(JSON.stringify(result).includes('must not return'),false);assert.equal((await app.fetch(agent('ai-preflight',{key:'wrong'}),env)).status,401);assert.equal(calls,1);const disconnected=createApp({},async()=>{throw new TypeError('network unavailable')});const network=await(await disconnected.fetch(agent('ai-preflight'),env)).json();assert.equal(network.httpStatus,null);assert.equal(network.transportError,'TypeError')});
test('API preflight is bounded and never accepts arbitrary prompts or endpoints',async()=>{const {env}=await setup();env.OPENAI_API_KEY='test-only-not-a-real-key';let calls=0;const app=createApp({},async(url,options)=>{calls++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(JSON.parse(options.body).input,'Reply with OK.');return Response.json({status:'completed'})});for(let i=0;i<3;i++)assert.equal((await app.fetch(agent('ai-preflight',{json:{url:'https://evil.test',prompt:'ignored'}}),env)).status,200);assert.equal((await app.fetch(agent('ai-preflight'),env)).status,429);assert.equal(calls,3)});
