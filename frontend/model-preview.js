'use strict';

const modelPreviewPath = /^\/api\/(?:modeling|fit)\/jobs\/[a-f0-9-]{36}\/model$/;
const modelPreviewLimit = 32 * 1024 * 1024;
let modelPreviewCurrent;
let modelPreviewLibrary;
let modelPreviewLibraryAttempts = 0;

function modelPreviewMarkup(job, description) {
  if (!modelPreviewPath.test(job.model)) return '<p class="error">模型地址不可用，请刷新任务。</p>';
  const garment = job.garmentId ? item(job.garmentId) : null;
  const size = Number(job.report?.bytes);
  return `<div class="model-preview" data-model-preview="${esc(job.model)}" data-model-label="${esc(description)}">
    <div class="model-preview-frame">
      <div class="model-preview-cover">
        ${garment ? `<figure>${img(garment.image,garment.name,'loading="lazy"')}<figcaption>衣橱原图</figcaption></figure>` : icon('hanger')}
        <p>三维模型已生成${size > 0 ? ` · ${(size/1048576).toFixed(1)} MB` : ''}</p>
      </div>
      <div class="model-preview-scene" hidden></div>
    </div>
    <progress class="model-preview-progress" aria-label="三维模型加载进度" max="100" hidden></progress>
    <p class="model-preview-status" role="status"></p>
    <div class="modeling-view-footer">
      <div class="model-preview-actions">
        <button class="button primary" type="button" data-preview-load>加载三维预览</button>
        <button class="button secondary" type="button" data-preview-cancel hidden>取消加载</button>
        <button class="button secondary" type="button" data-preview-reset hidden>重置视角</button>
        <a class="button secondary" href="${esc(job.model)}?download=1" download>下载 GLB</a>
      </div>
      <p>拖动旋转 · 滚轮或双指缩放</p>
    </div>
  </div>`;
}

function modelPreviewRelease(root) {
  const active = modelPreviewCurrent;
  if (!active || (root && !root.contains(active.pane))) return;
  modelPreviewCurrent = null;
  clearTimeout(active.timer);
  active.controller.abort();
  if (active.url) URL.revokeObjectURL(active.url);
}

const modelPreviewBaseRender = render;
render = function() {
  modelPreviewBaseRender();
  if (modelPreviewCurrent && !modelPreviewCurrent.pane.isConnected) modelPreviewRelease();
};

async function downloadPreview(path, signal, progress) {
  const response = await fetch(path, {credentials:'same-origin', signal, cache:'no-store'});
  if (response.status === 401) await localOffline?.clear();
  if (!response.ok) throw new Error(response.status === 401
    ? '登录已失效，请重新登录后预览。' : '模型文件暂时无法读取，请重试。');
  const total = response.headers.get('Content-Encoding') ? 0 : Number(response.headers.get('Content-Length'));
  if (total > modelPreviewLimit || !response.body) throw new Error('文件无法在此处预览，可以下载 GLB。');
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > modelPreviewLimit) {
        await reader.cancel();
        throw new Error('模型超过预览大小限制，可以下载 GLB。');
      }
      chunks.push(value);
      progress(bytes, total);
    }
  } finally { reader.releaseLock(); }
  if (bytes < 20 || (total && bytes !== total)) throw new Error('模型文件未完整接收，请重试。');
  return new Blob(chunks, {type:'model/gltf-binary'});
}

async function modelPreviewOpen(pane) {
  const path = pane.dataset.modelPreview;
  if (!modelPreviewPath.test(path)) return;
  modelPreviewRelease();
  const active = {pane, controller:new AbortController(), url:null, timer:null};
  modelPreviewCurrent = active;
  const button = pane.querySelector('[data-preview-load]');
  const cancel = pane.querySelector('[data-preview-cancel]');
  const reset = pane.querySelector('[data-preview-reset]');
  const cover = pane.querySelector('.model-preview-cover');
  const stage = pane.querySelector('.model-preview-scene');
  const status = pane.querySelector('.model-preview-status');
  const progress = pane.querySelector('progress');
  const stillOpen = () => modelPreviewCurrent === active && pane.isConnected;
  function say(message) { if (status.textContent !== message) status.textContent = message; }
  function fail(message, retry = true) {
    if (!stillOpen()) return;
    modelPreviewRelease(pane);
    stage.replaceChildren();
    stage.hidden = true;
    cover.hidden = false;
    progress.hidden = true;
    button.disabled = false;
    button.hidden = false;
    button.textContent = retry ? '重试预览' : '加载三维预览';
    cancel.hidden = true;
    reset.hidden = true;
    say(message);
  }
  button.disabled = true;
  cancel.hidden = false;
  reset.hidden = true;
  progress.hidden = false;
  progress.removeAttribute('value');
  say('正在连接模型文件…');
  function deadline(ms,message) {
    clearTimeout(active.timer);
    active.timer = setTimeout(() => fail(message),ms);
  }
  active.cancel = () => fail('已取消加载。',false);
  const timedOut = '模型暂未传来数据。可以重试，或直接下载 GLB。';
  deadline(35000,timedOut);
  try {
    if (!modelPreviewLibrary) {
      const attempt = ++modelPreviewLibraryAttempts;
      modelPreviewLibrary = import('/vendor/model-viewer-4.1.0.min.js' + (attempt > 1 ? '?attempt=' + attempt : '')).catch(error => {
        modelPreviewLibrary = null;
        throw error;
      });
    }
    const [blob] = await Promise.all([
      downloadPreview(path,active.controller.signal,(bytes,total) => {
        if (!stillOpen()) return;
        deadline(35000,timedOut);
        if (total) {
          const percent = Math.min(100,Math.floor(bytes*100/total));
          progress.value = percent;
          say(`正在下载模型 ${Math.floor(percent/10)*10}%`);
        } else {
          say(`正在下载模型 ${(bytes/1048576).toFixed(1)} MB`);
        }
      }),
      modelPreviewLibrary
    ]);
    if (!stillOpen()) return;
    const viewer = document.createElement('model-viewer');
    for (const [name,value] of Object.entries({
      'alt':pane.dataset.modelLabel,'camera-controls':'','camera-orbit':'0deg 85deg auto',
      'touch-action':'pan-y','shadow-intensity':'0.45','environment-image':'neutral',
      'interaction-prompt':'none','loading':'eager'
    })) viewer.setAttribute(name,value);
    viewer.addEventListener('load',() => {
      if (!stillOpen()) return;
      clearTimeout(active.timer);
      cover.hidden = true;
      progress.hidden = true;
      button.hidden = true;
      cancel.hidden = true;
      reset.hidden = false;
      say('三维预览已就绪。');
    },{once:true});
    viewer.addEventListener('error',event => fail(event.detail?.type === 'webglcontextlost'
      ? '设备暂时无法继续渲染。可以重试，或下载 GLB。'
      : '三维预览未能打开。可以重试，或下载 GLB。'));
    active.url = URL.createObjectURL(blob);
    viewer.setAttribute('src',active.url);
    stage.hidden = false;
    stage.replaceChildren(viewer);
    progress.removeAttribute('value');
    say('正在解析几何与纹理…');
    deadline(45000,'设备未能及时完成渲染。可以重试，或下载 GLB。');
  } catch (error) {
    fail(error.name === 'TypeError' ? '连接中断，或设备无法加载预览。可以重试或下载 GLB。' : error.message);
  }
}

document.addEventListener('click',event => {
  const button = event.target.closest('button');
  if (!button || (button.dataset.previewLoad === undefined && button.dataset.previewReset === undefined &&
      button.dataset.previewCancel === undefined)) return;
  const pane = button.closest('[data-model-preview]');
  if (!pane) return;
  if (button.dataset.previewLoad !== undefined) modelPreviewOpen(pane);
  else if (button.dataset.previewCancel !== undefined) modelPreviewCurrent?.cancel();
  else {
    const viewer = pane.querySelector('model-viewer');
    if (!viewer) return;
    viewer.cameraOrbit = '0deg 85deg auto';
    viewer.cameraTarget = 'auto auto auto';
    viewer.fieldOfView = 'auto';
    viewer.jumpCameraToGoal();
  }
});
