const authCookieName='__Host-weatherfit_session';
const guestCookieName='__Host-weatherfit_guest';
const authSessionSeconds=7*24*60*60;
const guestSessionSeconds=365*24*60*60;
const authHeaders={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};

class AccountError extends Error{
  constructor(status,message,code='ACCOUNT_ERROR'){super(message);this.status=status;this.code=code}
}

function authJSON(data,status=200,cookie){
  return Response.json(data,{status,headers:{...authHeaders,...(cookie?{'Set-Cookie':cookie}:{})}});
}

function authCookie(token,seconds){
  return sessionCookie(authCookieName,token,seconds);
}

function sessionCookie(name,token,seconds){
  return `${name}=${token}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
}

function authToken(request){
  const cookie=request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-weatherfit_session=([a-f0-9]{64})(?:;|$)/);
  return cookie?.[1]||null;
}

function authHex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')}
async function authDigest(value){
  return authHex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
}

export async function independentIdentity(request,db){
  const token=authToken(request);
  if(!token)return null;
  const row=await db.prepare('SELECT user_id,method FROM auth_sessions WHERE token_hash=? AND expires_at>?')
    .bind(await authDigest(token),Date.now()).first();
  return row?{id:row.user_id,method:row.method,displayName:'衣境用户'}:null;
}

export async function guestIdentity(request,db){
  const token=request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-weatherfit_guest=([a-f0-9]{64})(?:;|$)/)?.[1];
  if(!token)return null;
  const row=await db.prepare('SELECT user_id FROM guest_sessions WHERE token_hash=? AND expires_at>?')
    .bind(await authDigest(token),Date.now()).first();
  return row?{id:row.user_id,method:'guest',displayName:'衣境访客'}:null;
}

export async function startGuestSession(db){
  const token=authHex(crypto.getRandomValues(new Uint8Array(32)));
  const now=Date.now();
  await db.batch([
    db.prepare('DELETE FROM guest_sessions WHERE expires_at<=?').bind(now),
    db.prepare('INSERT INTO guest_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)')
      .bind(await authDigest(token),'guest-'+crypto.randomUUID(),now+guestSessionSeconds*1000)
  ]);
  return authJSON({ok:true},201,sessionCookie(guestCookieName,token,guestSessionSeconds));
}

function authSettings(env){
  const key=typeof env.AUTH_SUPABASE_PUBLISHABLE_KEY==='string'?env.AUTH_SUPABASE_PUBLISHABLE_KEY.trim():'';
  const root=typeof env.AUTH_SUPABASE_URL==='string'?env.AUTH_SUPABASE_URL.trim().replace(/\/$/,''):'';
  const configured=/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(root)&&key.startsWith('sb_publishable_');
  const localEmail=env.AUTH_EMAIL_ENABLED==='1'&&typeof env.SEND_LOGIN_CODE==='function'&&
    typeof env.AUTH_CODE_SECRET==='string'&&env.AUTH_CODE_SECRET.length>=32;
  return {root,key,localEmail,channels:{email:localEmail||configured&&env.AUTH_EMAIL_ENABLED==='1',phone:configured&&env.AUTH_SMS_ENABLED==='1'},
    legacy:env.AUTH_LEGACY_ENABLED!=='0'};
}

async function emailCodeDigest(secret,challenge,code){
  const encoder=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return authHex(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(challenge+':'+code))));
}

async function localEmailCode(env,challenge,contact,code){
  const db=env.DB,now=Date.now();
  if(code!==undefined){
    const digest=await emailCodeDigest(env.AUTH_CODE_SECRET,challenge,code);
    const row=await db.prepare('DELETE FROM auth_email_codes WHERE challenge=? AND digest=? AND expires_at>? RETURNING challenge')
      .bind(challenge,digest,now).first();
    if(!row)throw new AccountError(400,'验证码无效或已过期，请核对后重试。','AUTH_CODE_INVALID');
    return 'weatherfit-email:'+await authDigest(contact);
  }
  const sample=new Uint32Array(1);
  do{crypto.getRandomValues(sample)}while(sample[0]>=4294000000);
  const issued=String(sample[0]%1000000).padStart(6,'0');
  const digest=await emailCodeDigest(env.AUTH_CODE_SECRET,challenge,issued);
  await db.prepare(`INSERT INTO auth_email_codes(challenge,digest,expires_at) VALUES(?,?,?)
    ON CONFLICT(challenge) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at`).bind(challenge,digest,now+600000).run();
  try{await env.SEND_LOGIN_CODE(contact,issued)}
  catch{
    await db.prepare('DELETE FROM auth_email_codes WHERE challenge=? AND digest=?').bind(challenge,digest).run();
    throw new AccountError(502,'邮件发送失败，请稍后重试。','AUTH_DELIVERY_UNAVAILABLE');
  }
  await db.prepare('DELETE FROM auth_email_codes WHERE expires_at<=?').bind(now).run();
}

function authContact(channel,identifier){
  if(typeof identifier!=='string')throw new AccountError(400,'请填写邮箱或手机号。');
  const value=identifier.trim();
  if(channel==='email'&&value.length<=254&&/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(value))return value.toLowerCase();
  if(channel==='phone'){
    if(value.length<=40){
      const digits=value.replace(/[ ()-]/g,'');
      if(/^1[3-9]\d{9}$/.test(digits))return '+86'+digits;
      if(/^\+[1-9]\d{7,14}$/.test(digits))return digits;
    }
    throw new AccountError(400,'请填写有效手机号。国际号码请以 +区号 开头。');
  }
  throw new AccountError(400,'请填写有效邮箱。');
}

async function authLimit(db,key,max,windowMs){
  const now=Date.now(),window=Math.floor(now/windowMs);
  const result=await db.prepare(`INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?)
    ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count < ? RETURNING count`)
    .bind(`account:${key}:${window}`,(window+1)*windowMs,max).first();
  if(!result)throw new AccountError(429,'验证码请求过于频繁，请稍后再试。','AUTH_RATE_LIMIT');
}

async function authProviderRequest(settings,fetcher,path,body){
  let response;
  try{
    response=await fetcher(settings.root+'/auth/v1/'+path,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{apikey:settings.key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)
    });
  }catch{
    throw new AccountError(502,'验证码服务暂时无法连接，请稍后重试。','AUTH_DELIVERY_UNAVAILABLE');
  }
  if(response.status===429)throw new AccountError(429,'验证码请求过于频繁，请稍后再试。','AUTH_RATE_LIMIT');
  if(!response.ok){
    if(path==='verify'&&[400,403,422].includes(response.status)){
      throw new AccountError(400,'验证码无效或已过期，请核对后重试。','AUTH_CODE_INVALID');
    }
    throw new AccountError(502,'验证码服务未能完成请求，请检查该渠道的开通状态后重试。','AUTH_DELIVERY_UNAVAILABLE');
  }
  if(path!=='verify')return null;
  try{return await response.json()}
  catch{throw new AccountError(502,'验证码服务返回的数据无法读取。','AUTH_PROVIDER_INVALID')}
}

function authSubject(settings,response,channel,contact){
  const user=response?.user;
  const confirmed=channel==='email'?user?.email_confirmed_at:user?.phone_confirmed_at;
  const matched=channel==='email'?typeof user?.email==='string'&&user.email.toLowerCase()===contact:
    typeof user?.phone==='string'&&user.phone.replace(/^\+/, '')===contact.slice(1);
  if(typeof response?.access_token!=='string'||!response.access_token||typeof user?.id!=='string'||
     !/^[a-f0-9-]{36}$/i.test(user.id)||typeof confirmed!=='string'||!confirmed||!matched){
    throw new AccountError(502,'无法确认验证码对应的账号，请重新发送。','AUTH_PROVIDER_INVALID');
  }
  return new URL(settings.root).hostname+':'+user.id.toLowerCase();
}

async function authResolveUser(db,subject,linkUser){
  const id=linkUser?.id||'account-'+crypto.randomUUID();
  await db.prepare('INSERT INTO auth_identities(subject,user_id,created_at) VALUES(?,?,?) ON CONFLICT(subject) DO NOTHING')
    .bind(subject,id,Date.now()).run();
  const found=await db.prepare('SELECT user_id FROM auth_identities WHERE subject=?').bind(subject).first();
  if(linkUser&&found.user_id!==linkUser.id)throw new AccountError(409,'此邮箱或手机号已经绑定另一个衣境账号。','AUTH_IDENTITY_ALREADY_BOUND');
  return found.user_id;
}

export async function handleAccount(request,env,{legacyUser,fetcher,bodyJSON}){
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/api/auth/'))return null;
  const db=env.DB,settings=authSettings(env);
  try{
    if(url.pathname==='/api/auth/status'&&request.method==='GET'){
      return authJSON({channels:settings.channels,legacy:settings.legacy,platformSignedIn:!!legacyUser});
    }
    if(request.method!=='POST')throw new AccountError(405,'请求方式无效。');
    if(request.headers.get('Origin')!==url.origin)throw new AccountError(403,'请求来源不受信任。','INVALID_ORIGIN');
    if(url.pathname==='/api/auth/signout'){
      const prior=authToken(request);
      if(prior)await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await authDigest(prior)).run();
      return authJSON({ok:true},200,authCookie('',0));
    }
    if(!['/api/auth/start','/api/auth/verify'].includes(url.pathname))throw new AccountError(404,'登录接口不存在。');
    const input=await bodyJSON(request);
    const channel=input?.channel,mode=input?.mode??'login';
    if(!['email','phone'].includes(channel)||!['login','link'].includes(mode))throw new AccountError(400,'请选择邮箱或手机号。');
    if(!settings.channels[channel])throw new AccountError(503,'此验证码渠道尚未启用。','AUTH_CHANNEL_DISABLED');
    const linkUser=mode==='link'?(await independentIdentity(request,db)||legacyUser):null;
    if(mode==='link'&&!linkUser)throw new AccountError(401,'请先登录要保留数据的衣境账号。','AUTH_LINK_REQUIRED');
    const contact=authContact(channel,input.identifier);
    const digest=await authDigest(contact);
    const local=channel==='email'&&settings.localEmail;
    const challenge=local?await authDigest(JSON.stringify([digest,mode,linkUser?.id||null])):null;
    if(url.pathname.endsWith('/start')){
      await authLimit(db,'send:'+digest,1,60000);
      await authLimit(db,'hourly:'+digest,5,3600000);
      await authLimit(db,'volume:'+channel,channel==='phone'?100:300,86400000);
      if(local)await localEmailCode(env,challenge,contact);
      else await authProviderRequest(settings,fetcher,'otp',{[channel]:contact,create_user:true,...(channel==='phone'?{channel:'sms'}:{})});
      await db.prepare('DELETE FROM rate_limits WHERE expires_at<?').bind(Date.now()).run();
      return authJSON({ok:true,retryAfter:60});
    }
    const token=input.code;
    if(typeof token!=='string'||!/^\d{6,10}$/.test(token))throw new AccountError(400,'请输入收到的数字验证码。');
    await authLimit(db,'verify:'+digest,10,600000);
    const subject=local?await localEmailCode(env,challenge,contact,token):authSubject(settings,
      await authProviderRequest(settings,fetcher,'verify',{[channel]:contact,type:channel==='email'?'email':'sms',token}),channel,contact);
    const userId=await authResolveUser(db,subject,linkUser);
    const fresh=authHex(crypto.getRandomValues(new Uint8Array(32)));
    const now=Date.now(),prior=authToken(request);
    await db.batch([
      db.prepare('INSERT INTO auth_sessions(token_hash,user_id,method,expires_at) VALUES(?,?,?,?)')
        .bind(await authDigest(fresh),userId,channel,now+authSessionSeconds*1000),
      db.prepare('DELETE FROM auth_sessions WHERE expires_at<=? OR token_hash=?').bind(now,prior?await authDigest(prior):'')
    ]);
    return authJSON({ok:true},200,authCookie(fresh,authSessionSeconds));
  }catch(error){
    if(error instanceof AccountError)return authJSON({error:error.message,code:error.code},error.status);
    throw error;
  }
}
