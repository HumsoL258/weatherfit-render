import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../worker/index.js';
import {makeDB,makeBucket,request,upload} from './helpers.mjs';

const email={channel:'email',identifier:'test@example.test'};
const phone={channel:'phone',identifier:'138 0013 8000'};
const profile={displayName:'我的衣橱',city:'hangzhou',style:'简约自然'};
const cookie=response=>response.headers.get('Set-Cookie')?.split(';')[0];

function setup(){
  const requests=[];
  const env={DB:makeDB(),BUCKET:makeBucket(),AUTH_SUPABASE_URL:'https://stub.supabase.co',
    AUTH_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_mock',AUTH_EMAIL_ENABLED:'1',AUTH_SMS_ENABLED:'1',AUTH_LEGACY_ENABLED:'1'};
  const app=createApp({},async(url,options)=>{
    const input=JSON.parse(options.body);
    requests.push({url,input,headers:options.headers});
    if(url.endsWith('/otp'))return Response.json({});
    if(input.token==='000000')return Response.json({code:'otp_expired'},{status:403});
    const channel=input.email?'email':'phone';
    const user={id:channel==='email'?'a433f894-4b5e-49f0-8c00-820a57f16f66':'b433f894-4b5e-49f0-8c00-820a57f16f66'};
    user[channel]=input[channel];
    user[channel+'_confirmed_at']=new Date().toISOString();
    if(input.token==='111111')user[channel]=channel==='email'?'different@example.test':'+8613800000000';
    return Response.json({access_token:'mock-provider-access',refresh_token:'mock-provider-refresh',user});
  });
  const call=(path,{token,...options}={})=>{
    const req=request(path,{user:null,...options});
    if(token)req.headers.set('Cookie',token);
    return app.fetch(req,env);
  };
  const post=(path,json,options={})=>call(path,{method:'POST',json,...options});
  return {post,call,env,requests};
}

test('email OTP creates an independent private session and logout invalidates it',async()=>{
  const {post,call,env,requests}=setup();
  env.AUTH_LEGACY_ENABLED='0';
  assert.deepEqual(await (await call('/api/auth/status')).json(),{channels:{email:true,phone:true},legacy:false,platformSignedIn:false});
  assert.equal((await call('/api/me',{user:'alice'})).status,401);
  assert.equal((await post('/api/auth/start',email,{origin:'https://unexpected.test'})).status,403);
  assert.equal((await post('/api/auth/start',{...email,identifier:'TEST@Example.TEST'})).status,200);
  assert.equal(requests[0].url,'https://stub.supabase.co/auth/v1/otp');
  assert.deepEqual(requests[0].input,{email:'test@example.test',create_user:true});
  const loggedIn=await post('/api/auth/verify',{...email,code:'123456'});
  const token=cookie(loggedIn);
  assert.equal(loggedIn.status,200);
  assert.match(loggedIn.headers.get('Set-Cookie'),/^__Host-weatherfit_session=[a-f0-9]{64}; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax$/);
  assert.deepEqual(await loggedIn.json(),{ok:true});
  assert.notEqual((await env.DB.prepare('SELECT token_hash AS token FROM auth_sessions').first()).token,token.split('=')[1]);
  assert.ok(requests[1].url.endsWith('/verify'));
  assert.equal(requests[1].input.type,'email');
  const me=await(await call('/api/me',{token})).json();
  assert.equal(me.user.loginMethod,'email');
  assert.equal(me.user.created,false);
  assert.equal((await post('/api/profile',profile,{token})).status,200);
  assert.equal((await post('/api/auth/signout',{}, {token})).status,200);
  assert.equal((await call('/api/me',{token})).status,401);
});

test('phone binding preserves legacy ownership and permits later independent logins',async()=>{
  const {post,call,env,requests}=setup();
  assert.equal((await post('/api/profile',profile,{user:'alice'})).status,200);
  const added=await call('/api/garments',{user:'alice',method:'POST',body:upload('已有风衣','外套','3')});
  assert.equal(added.status,201);
  assert.equal((await post('/api/auth/start',{...phone,mode:'link'})).status,401);
  assert.equal((await post('/api/auth/start',{...phone,mode:'link'},{user:'alice'})).status,200);
  assert.deepEqual(requests[0].input,{phone:'+8613800138000',channel:'sms',create_user:true});
  const bind=await post('/api/auth/verify',{...phone,mode:'link',code:'123456'},{user:'alice'});
  assert.equal(bind.status,200);
  assert.equal(requests[1].input.type,'sms');
  const token=cookie(bind);
  const sameOwner=await(await call('/api/me',{token})).json();
  assert.equal(sameOwner.user.id,'alice');
  assert.equal(sameOwner.user.loginMethod,'phone');
  assert.equal((await(await call('/api/garments',{token})).json()).garments[0].name,'已有风衣');
  env.AUTH_LEGACY_ENABLED='0';
  const later=await post('/api/auth/verify',{...phone,code:'123456'});
  assert.equal(later.status,200);
  assert.equal((await(await call('/api/me',{token:cookie(later)})).json()).user.id,'alice');
  assert.equal((await call('/api/garments')).status,401);
});

test('new contacts cannot claim an account silently and already-bound identities cannot be reassigned',async()=>{
  const {post,call}=setup();
  const first=await post('/api/auth/verify',{channel:'email',identifier:'alice@example.test',code:'123456'});
  const id=(await (await call('/api/me',{token:cookie(first)})).json()).user.id;
  assert.notEqual(id,'alice');
  const conflict=await post('/api/auth/verify',{channel:'email',identifier:'alice@example.test',mode:'link',code:'123456'},{user:'alice'});
  assert.equal(conflict.status,409);
  assert.equal(conflict.headers.get('Set-Cookie'),null);
  assert.equal((await (await call('/api/me',{token:cookie(first)})).json()).user.id,id);
});

test('unconfigured delivery and invalid OTPs never produce a login session',async()=>{
  const {post,call,env,requests}=setup();
  env.AUTH_SMS_ENABLED='0';
  assert.equal((await post('/api/auth/start',phone)).status,503);
  assert.equal(requests.length,0);
  const expired=await post('/api/auth/verify',{...email,code:'000000'});
  assert.equal(expired.status,400);
  assert.equal(expired.headers.get('Set-Cookie'),null);
  const mismatch=await post('/api/auth/verify',{...email,code:'111111'});
  assert.equal(mismatch.status,502);
  assert.equal(mismatch.headers.get('Set-Cookie'),null);
  assert.equal((await call('/api/me')).status,401);
  const before=(await env.DB.prepare('SELECT COUNT(*) AS count FROM auth_sessions').first()).count;
  assert.equal(before,0);
});
