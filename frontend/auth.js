'use strict';

const account={channels:{email:false,phone:false},legacy:false,platformSignedIn:false,guestMode:false,channel:'email'};
const accountLabels={email:'邮箱',phone:'手机号'};

async function loadAccountStatus(){
  try{Object.assign(account,await api('/api/auth/status'))}catch{}
  if(!account.channels[account.channel])account.channel=account.channels.email?'email':'phone';
}

function accountForm(mode){
  const {channel,channels}=account,email=channel==='email';
  const methods=Object.entries(accountLabels).filter(([value])=>channels[value]);
  return `<form id="account-form" class="account-form" data-channel="${channel}" data-mode="${mode}">
    ${methods.length>1?`<div class="account-methods" role="group" aria-label="验证码方式">
      ${methods.map(([value,label])=>`<button type="button" data-account-channel="${value}"
        aria-pressed="${channel===value}">${label}</button>`).join('')}
    </div>`:''}
    <label for="account-contact">${accountLabels[channel]}</label>
    <input class="input" id="account-contact" name="identifier" type="${email?'email':'tel'}"
      autocomplete="${email?'email':'tel'}" maxlength="${email?254:40}"
      placeholder="${email?'name@example.com':'大陆手机号可直接填写'}" required>
    <div class="account-verify" hidden>
      <label for="account-code">验证码</label>
      <input class="input" id="account-code" name="code" type="text" inputmode="numeric" pattern="[0-9]{6,10}"
        maxlength="10" autocomplete="one-time-code" placeholder="输入收到的数字验证码">
    </div>
    <div class="account-buttons">
      <button class="button primary" type="submit">发送验证码</button>
      <button class="button secondary" type="button" data-account-action="send" hidden>重新发送</button>
    </div>
    <p class="field-help account-status" role="status">验证码将发送到你填写的${accountLabels[channel]}。</p>
  </form>`;
}

function accountLoginPage(){
  return `${heading('衣境 WeatherFit','登录后，在网页和手机上使用同一个衣橱。')}
    <section class="login-panel account-login-panel panel" aria-labelledby="account-title">
      <h2 id="account-title">注册或登录衣境</h2>
      ${account.channels.email||account.channels.phone?accountForm('login'):'<p class="notice" role="status">登录服务暂不可用。请稍后刷新页面重试。</p>'}
      ${account.legacy?`<div class="account-legacy"><a href="/signin-with-chatgpt?return_to=%2F" target="_top">用原有 ChatGPT 账号继续</a>
        <p class="field-help">已有衣橱可以先登录原账号，再到个人档案绑定邮箱或手机号。</p></div>`:''}
      ${state.error?`<p class="error" role="alert">${esc(state.error)}</p>`:''}
    </section>`;
}

function accountProfileControls(user){
  if(account.guestMode)return '';
  const link=account.channels.email||account.channels.phone;
  return `<div class="account-profile-controls">${link?`<button class="button secondary" type="button"
    data-account-action="link">绑定邮箱或手机号</button>`:''}
    ${user.loginMethod==='chatgpt'?`<a class="button secondary" href="/signout-with-chatgpt?return_to=%2F" target="_top">退出登录</a>`:
      '<button class="button secondary" type="button" data-account-action="signout">退出登录</button>'}</div>`;
}

function accountLinkDialog(){
  openDialog(`${dialogHead('绑定登录方式')}<p>验证邮箱或手机号后，可以用它登录当前衣橱。</p>${accountForm('link')}`);
}

function accountStatus(form,message,error=false){
  const status=form.querySelector('.account-status');
  status.textContent=message;
  status.classList.toggle('error',error);
}

function accountResend(form,button,ends){
  if(!form.isConnected)return;
  const seconds=Math.max(0,Math.ceil((ends-Date.now())/1000));
  button.disabled=seconds>0;
  button.textContent=seconds?`重新发送（${seconds} 秒）`:'重新发送';
  if(seconds)setTimeout(()=>accountResend(form,button,ends),1000);
}

async function accountSend(form){
  if(!form.elements.identifier.reportValidity()||form.dataset.sending)return;
  const {channel,mode}=form.dataset;
  const contact=form.elements.identifier;
  const submit=form.querySelector('[type=submit]');
  const resend=form.querySelector('[data-account-action="send"]');
  const verification=form.querySelector('.account-verify');
  const identifier=contact.value.trim();
  form.dataset.sending='1';
  submit.disabled=true;
  resend.disabled=true;
  contact.readOnly=true;
  try{
    accountStatus(form,'正在请求发送验证码…');
    const sent=await api('/api/auth/start',{method:'POST',body:JSON.stringify({channel,mode,identifier})});
    verification.hidden=false;
    resend.hidden=false;
    submit.textContent=mode==='link'?'验证并绑定':'验证并进入衣境';
    form.elements.code.value='';
    form.elements.code.required=true;
    form.elements.code.focus();
    accountStatus(form,'发送请求已受理。收到验证码后，请输入并验证。');
    accountResend(form,resend,Date.now()+sent.retryAfter*1000);
  }catch(error){accountStatus(form,error.message,true);resend.disabled=false}
  finally{delete form.dataset.sending;contact.readOnly=false;submit.disabled=false}
}

async function accountVerify(form){
  const code=form.elements.code;
  if(!code.value.trim()){
    accountStatus(form,'请先发送验证码，再输入收到的数字。',true);
    return;
  }
  const button=form.querySelector('[type=submit]');
  if(button.disabled)return;
  button.disabled=true;
  try{
    accountStatus(form,'正在验证…');
    await api('/api/auth/verify',{method:'POST',body:JSON.stringify({
      channel:form.dataset.channel,mode:form.dataset.mode,identifier:form.elements.identifier.value.trim(),code:code.value.trim()
    })});
    location.reload();
  }catch(error){accountStatus(form,error.message,true);button.disabled=false}
}

document.addEventListener('submit',event=>{
  if(event.target.id!=='account-form')return;
  event.preventDefault();
  const form=event.target;
  action(()=>form.querySelector('.account-verify').hidden?accountSend(form):accountVerify(form));
});

document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button)return;
  const {accountAction,accountChannel}=button.dataset;
  if(accountChannel&&accountChannel!==account.channel){
    const form=button.closest('#account-form');
    if(form.dataset.sending)return;
    account.channel=accountChannel;
    form.outerHTML=accountForm(form.dataset.mode);
    const changed=document.getElementById('account-contact');
    if(changed.disabled)$('[data-account-channel="'+accountChannel+'"]').focus();
    else changed.focus();
  }
  if(accountAction==='send')action(()=>accountSend(button.closest('#account-form')));
  if(accountAction==='link')accountLinkDialog();
  if(accountAction==='signout')action(async()=>{
    button.disabled=true;
    try{
      await api('/api/auth/signout',{method:'POST'});
      await localOffline?.clear();
      if(account.platformSignedIn)location.assign('/signout-with-chatgpt?return_to=%2F');
      else location.reload();
    }finally{button.disabled=false}
  });
});
