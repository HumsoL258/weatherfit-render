'use strict';

const offline = (() => {
  if (new URLSearchParams(location.search).get('app') === 'android') return null;
  const storageKey = 'weatherfit-offline-owner';
  const cacheName = 'weatherfit-private-v1';
  const lifetime = 24 * 60 * 60 * 1000;
  const imagePath = /^\/api\/garments\/[a-f0-9-]{36}\/(?:image|cutout)$/;
  let owner = '';
  let activeSnapshot = null;
  let writes = Promise.resolve();
  const queuedImages = new WeakSet();
  const localURL = (id, key) => location.origin + '/_weatherfit_local/' + encodeURIComponent(id) + '/' + key;
  const storedOwner = () => { try { return localStorage.getItem(storageKey) || ''; } catch { return ''; } };

  function queue(work) {
    writes = writes.then(work).catch(() => {});
    return writes;
  }

  function clear() {
    owner = '';
    activeSnapshot = null;
    try { localStorage.removeItem(storageKey); } catch {}
    return queue(() => caches.delete(cacheName));
  }

  async function verify(user) {
    const next = ['email', 'phone'].includes(user.loginMethod) ? user.id : '';
    if (!next || storedOwner() !== next) await clear();
    if (!next) return;
    owner = next;
    try { localStorage.setItem(storageKey, owner); } catch {}
    activeSnapshot = await read();
  }

  async function read() {
    const id = storedOwner();
    if (!id) return null;
    try {
      await writes;
      const cache = await caches.open(cacheName);
      const result = await cache.match(localURL(id, 'snapshot'));
      const snapshot = await result?.json();
      if (id !== storedOwner() || snapshot?.user?.id !== id) return null;
      if (Date.now() - snapshot.savedAt > lifetime) { await clear(); return null; }
      return snapshot;
    } catch { return null; }
  }

  function save(state, part) {
    const id = owner;
    if (!id || state.user?.id !== id || storedOwner() !== id) return;
    const snapshot = {
      ...activeSnapshot,
      user: state.user, cities: state.cities,
      savedAt: Date.now()
    };
    if (part === 'wardrobe') {
      snapshot.garments = state.garments.map(({id, name, category, color, warmth, style, status, image}) =>
        ({id, name, category, color, warmth, style, status, image}));
      snapshot.wardrobeAt = state.lastSync;
    }
    if (part === 'weather' && state.weather) {
      snapshot.weather = state.weather;
      snapshot.weatherAt = Date.now();
    }
    activeSnapshot = snapshot;
    const body = JSON.stringify(snapshot);
    return queue(async () => {
      if (storedOwner() !== id) return;
      const cache = await caches.open(cacheName);
      await cache.put(localURL(id, 'snapshot'), new Response(body));
      if (part === 'wardrobe') {
        const keep = new Set(snapshot.garments.map(g => localURL(id, 'thumb' + g.image)));
        for (const key of await cache.keys()) {
          if (key.url.startsWith(localURL(id, 'thumb/')) && !keep.has(key.url)) await cache.delete(key);
        }
      }
    });
  }

  function saveImage(image) {
    const path = image.getAttribute('data-cloud-image');
    const id = owner;
    if (!id || storedOwner() !== id || !imagePath.test(path) || queuedImages.has(image) || !image.naturalWidth) return;
    queuedImages.add(image);
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 192 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob || blob.size > 65536) return;
      queue(async () => {
        if (storedOwner() !== id || !activeSnapshot?.garments?.some(garment => garment.image === path)) return;
        await (await caches.open(cacheName)).put(localURL(id, 'thumb' + path), new Response(blob, {
          headers: {'Content-Type': blob.type}
        }));
      });
    }, 'image/webp', 0.76);
  }

  async function restoreImages(root, id) {
    try {
      const cache = await caches.open(cacheName);
      await Promise.all([...root.querySelectorAll('[data-cloud-image]')].map(async image => {
        const path = image.dataset.cloudImage;
        if (!imagePath.test(path)) return;
        const response = await cache.match(localURL(id, 'thumb' + path));
        if (!response || !image.isConnected || storedOwner() !== id) return;
        const url = URL.createObjectURL(await response.blob());
        const release = () => URL.revokeObjectURL(url);
        image.addEventListener('load', release, {once:true});
        image.addEventListener('error', release, {once:true});
        image.src = url;
      }));
    } catch {}
  }

  if (navigator.serviceWorker && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  document.addEventListener('load', event => {
    if (event.target instanceof HTMLImageElement && event.target.hasAttribute('data-cloud-image') &&
        event.target.getAttribute('src') === event.target.getAttribute('data-cloud-image')) saveImage(event.target);
  }, true);

  return { clear, read, verify, save, restoreImages, storageKey };
})();
