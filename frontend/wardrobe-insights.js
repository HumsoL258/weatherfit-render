'use strict';

const insightRequests=new WeakMap();

function packingPanel(plan){
  if(!plan?.dates?.length)return '';
  const start=plan.dates[0],end=plan.dates[Math.min(2,plan.dates.length-1)],last=plan.dates.at(-1);
  return `<details class="wardrobe-insight">
    <summary>按行程生成打包清单</summary>
    <p>合并所选日期的日程，允许跨日复用同一件衣物。</p>
    <form id="packing-form" class="insight-controls" data-city="${esc(plan.city)}">
      <label>开始日期<input class="input" type="date" name="start" value="${start}" min="${start}" max="${last}" required></label>
      <label>结束日期<input class="input" type="date" name="end" value="${end}" min="${start}" max="${last}" required></label>
      <button type="submit" class="button primary">生成清单</button>
    </form>
    <div class="insight-result" aria-live="polite"></div>
  </details>`;
}

function packingResult(result){
  if(!result.events.length)return '<p class="insight-message">所选日期还没有日程。切换日期添加日程后，再生成清单。</p>';
  const {items,events,covered,separateCount}=result;
  const names=new Map(items.map(garment=>[garment.id,garment.name]));
  const status=items.length?`带 <strong>${items.length} 件</strong>，覆盖 ${covered} / ${events.length} 项日程`:`当前能覆盖 0 / ${events.length} 项日程`;
  return `<div class="insight-summary"><p>${status}</p>${separateCount>items.length?`<small>清单中的搭配合计使用 ${separateCount} 件次，重复使用的衣物只需带一次。</small>`:''}
    ${result.stale?'<small>本清单使用缓存天气，请在出发前刷新。</small>':''}</div>
    ${items.length?`<ul class="insight-list packing-list" aria-label="衣物打包清单">${items.map(garment=>`<li><label><input type="checkbox">
      <span><strong>${esc(garment.name)}</strong><small>${esc(garment.category)} · 用于 ${garment.uses} 项日程</small></span></label></li>`).join('')}</ul>`:''}
    ${result.rain?'<p>部分日程有降水预报，可另带雨具。</p>':''}
    <h3>按日程查看</h3><ul class="insight-list">${events.map(event=>`<li><strong>${esc(event.title)}</strong>
      <small>${esc(event.date)} · ${esc(event.start)}–${esc(event.end)} · ${esc(event.scene)}</small>
      <p>${event.status==='covered'?event.items.map(id=>esc(names.get(id))).join('、'):event.status==='forecast_missing'?'该时段预报暂缺，等待天气更新。':`可穿衣物缺少符合条件的${event.missing.map(esc).join('、')}。`}</p></li>`).join('')}</ul>`;
}

function purchasePanel(garment){
  return `<section class="wardrobe-insight" data-purchase-panel ${garment?`data-garment-id="${esc(garment.id)}"`:''}>
    <h3>买前算算能搭几套</h3>
    <p>按品类、厚薄和场景，用你的可穿衣物测算完整搭配。</p>
    <div class="insight-controls">
      <label>搭配场景<select class="input" name="purchaseScene">${options(weatherPlanScenes,'日常通勤')}</select></label>
      <button type="button" class="button secondary" data-measure-purchase>测算搭配</button>
    </div>
    <div class="insight-result" aria-live="polite"></div>
  </section>`;
}

function purchaseResult(result){
  return `<div class="insight-summary"><p><strong>新增 ${result.count} 套</strong>含「${esc(result.candidate.name)}」的搭配</p>
    <small>${esc(result.scene)} · ${esc(warmthNames[result.warmth])}${result.coat?' · 含外套':''} · 现有衣橱已有 ${result.before} 套</small></div>
    ${!result.suitable?'<p class="insight-message">这件衣物的风格与所选场景不匹配，可以换个场景试试。</p>':result.missing.length?`<p class="insight-message">还缺符合条件的${result.missing.map(esc).join('、')}。</p>`:''}
    ${result.samples.length?`<h4>搭配示例</h4><ol class="insight-list">${result.samples.map(sample=>`<li>${sample.map(entry=>entry.candidate?`<strong>${esc(entry.name)}</strong>`:esc(entry.name)).join(' · ')}</li>`).join('')}</ol>`:''}
    ${result.alternatives.length?`<h4>衣橱里的相近款</h4><ul class="insight-list">${result.alternatives.map(garment=>`<li>
      <button type="button" class="text-button" data-detail="${esc(garment.id)}">${esc(garment.name)}</button>
      <small>${esc(garment.color)} · ${esc(warmthNames[garment.warmth])} · ${esc(garment.style)}</small></li>`).join('')}</ul>`:''}`;
}

async function renderInsight(panel,button,loading,load,format){
  const output=panel.querySelector('.insight-result');
  button.disabled=true;
  const initialLabel=button.textContent;
  button.textContent=loading;
  output.textContent=loading+'…';
  output.setAttribute('aria-busy','true');
  const request=Symbol();
  insightRequests.set(panel,request);
  try{
    const result=await load();
    if(insightRequests.get(panel)===request)output.innerHTML=format(result);
  }catch(error){
    if(insightRequests.get(panel)===request)output.innerHTML=`<p class="error" role="alert">${esc(error.message)}</p>`;
  }finally{
    insightRequests.delete(panel);
    output.removeAttribute('aria-busy');
    button.textContent=initialLabel;
    button.disabled=false;
  }
}

document.addEventListener('submit',event=>{
  const form=event.target;
  if(form.id!=='packing-form')return;
  event.preventDefault();
  const {start,end}=Object.fromEntries(new FormData(form));
  const panel=form.closest('.wardrobe-insight'),button=form.querySelector('button');
  if(button.disabled)return;
  if(start>end){panel.querySelector('.insight-result').innerHTML='<p class="error" role="alert">结束日期不能早于开始日期。</p>';return}
  renderInsight(panel,button,'正在生成',()=>api('/api/schedule/packing?'+new URLSearchParams({city:form.dataset.city,start,end})),packingResult);
});

document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(button?.dataset.measurePurchase===undefined||button.disabled)return;
  const panel=button.closest('[data-purchase-panel]');
  const form=panel.closest('.product-preview')?.querySelector('#product-confirm-form');
  if(form&&!form.reportValidity())return;
  const garmentId=panel.dataset.garmentId;
  const data=garmentId?{garmentId}:productDraftFields(form);
  data.scene=panel.querySelector('select').value;
  renderInsight(panel,button,'正在测算',()=>api('/api/wardrobe/purchase-impact',{method:'POST',body:JSON.stringify(data)}),purchaseResult);
});

document.addEventListener('input',event=>{
  const input=event.target;
  const panel=input.closest('#packing-form')?.closest('.wardrobe-insight')||
    input.closest('#product-confirm-form')?.closest('.product-preview')?.querySelector('[data-purchase-panel]')||
    (input.name==='purchaseScene'?input.closest('[data-purchase-panel]'):null);
  if(!panel)return;
  const output=panel.querySelector('.insight-result');
  insightRequests.delete(panel);
  output.textContent='';
  output.removeAttribute('aria-busy');
});
