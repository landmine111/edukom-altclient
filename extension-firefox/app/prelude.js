// Extension page setup: resolves protected media links to local blob URLs.

import { runtime } from './static/js/api.js';

window.KOMPAS_EXT = true;
window.KOMPAS_BASE = '/app';

const PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(String(str || ''));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s) {
  let b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  while (b.length % 4) b += '=';
  const bin = atob(b);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

window.KOMPAS_EXT_MEDIA_URL = function (path, kind) {
  const marker = b64urlEncode(path);
  if (kind === 'file') return `#kompas-media=${marker}`;
  return `${PLACEHOLDER}#kompas-media=${marker}`;
};

function downloadUrl(url, name, revoke = false) {
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = name || 'download';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (revoke) setTimeout(() => URL.revokeObjectURL(url), 8000);
  } catch (e) { /* ignore */ }
}

let hydrating = false;
let hydrateScheduled = false;
async function hydrateMedia() {
  if (hydrating) return;
  hydrating = true;
  try {
    for (const img of document.querySelectorAll('img')) {
      if (img.dataset.kompasMedia) continue;
      const src = img.getAttribute('src') || '';
      const idx = src.indexOf('#kompas-media=');
      if (idx < 0) continue;
      img.dataset.kompasMedia = 'pending';
      let path = '';
      try { path = b64urlDecode(src.slice(idx + '#kompas-media='.length)); } catch (e) { img.style.display = 'none'; continue; }
      try {
        const url = await runtime.mediaUrl(path);
        img.dataset.kompasMedia = 'done';
        img.src = url;
      } catch (e) {
        img.style.display = 'none';
      }
    }
  } finally {
    hydrating = false;
  }
}

function scheduleHydrate() {
  if (hydrateScheduled) return;
  hydrateScheduled = true;
  requestAnimationFrame(() => {
    hydrateScheduled = false;
    hydrateMedia();
  });
}

const observer = new MutationObserver(scheduleHydrate);
observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });

document.addEventListener('error', (ev) => {
  const el = ev.target;
  if (el && el.tagName === 'IMG' && el.dataset && el.dataset.avatar) el.style.display = 'none';
}, true);

document.addEventListener('click', (ev) => {
  const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
  if (!a) return;
  const href = a.getAttribute('href') || '';
  if (href.includes('#kompas-media=')) {
    ev.preventDefault();
    ev.stopPropagation();
    let path = '';
    try { path = b64urlDecode(href.slice(href.indexOf('#kompas-media=') + '#kompas-media='.length)); } catch (e) { return; }
    const win = window.open('', '_blank');
    runtime.mediaUrl(path).then((url) => {
      if (win) {
        try { win.location.replace(url); } catch (e) { try { win.close(); } catch (e2) { /* ignore */ } downloadUrl(url, path.split('/').pop() || 'file'); }
      } else {
        downloadUrl(url, path.split('/').pop() || 'file');
      }
    }).catch(() => {
      if (win) { try { win.close(); } catch (e) { /* ignore */ } }
    });
    return;
  }
  if (href.includes('/api/cache/export')) {
    ev.preventDefault();
    ev.stopPropagation();
    runtime.exportCache().then((data) => {
      const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{6})$/, '$1-$2');
      downloadUrl(URL.createObjectURL(blob), `kompas-cache-${stamp}.json`, true);
    }).catch(() => {});
  }
}, true);
