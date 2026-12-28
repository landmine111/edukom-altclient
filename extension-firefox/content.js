// Overlay and Edukom bridge on ucenik.edukom.org; waits for a normal login session first.
(() => {
  const API_BASE = 'https://ucenik.edukom.org';
  const EXT_BASE = (globalThis.browser || globalThis.chrome).runtime.getURL('');
  const EXT_ORIGIN = new URL(EXT_BASE).origin;
  const KEY_ACCESS = 'edukom.accessToken';
  const KEY_REFRESH = 'edukom.refreshToken';
  const KEY_MS = 'edukom.microsoftToken';

  let host = null;
  let iframe = null;
  let classicBtn = null;
  let classicMode = false;
  let lastSig = '';
  let invalidSig = '';
  let refreshPromise = null;
  let viewportBound = false;

  // Token bridge
  function lsGet(key) {
    try { const v = localStorage.getItem(key); if (v) return v; } catch (e) { /* ignore */ }
    try { const v = sessionStorage.getItem(key); if (v) return v; } catch (e) { /* ignore */ }
    return '';
  }
  function readTokens() {
    return { access: lsGet(KEY_ACCESS), refresh: lsGet(KEY_REFRESH) };
  }
  function tokenSig(t) {
    return `${String((t && t.access) || '').slice(-32)}|${String((t && t.refresh) || '').slice(-24)}`;
  }
  function writeTokens(access, refresh) {
    try {
      localStorage.setItem(KEY_ACCESS, access);
      localStorage.setItem(KEY_REFRESH, refresh);
    } catch (e) { /* ignore */ }
    try {
      sessionStorage.removeItem(KEY_ACCESS);
      sessionStorage.removeItem(KEY_REFRESH);
    } catch (e) { /* ignore */ }
  }
  function clearTokens() {
    for (const st of [localStorage, sessionStorage]) {
      try { st.removeItem(KEY_ACCESS); st.removeItem(KEY_REFRESH); st.removeItem(KEY_MS); } catch (e) { /* ignore */ }
    }
  }
  function decodeJwt(token) {
    try {
      const parts = String(token || '').split('.');
      if (parts.length < 2) return {};
      let b = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      const bin = atob(b);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const data = JSON.parse(new TextDecoder('utf-8').decode(bytes));
      return data && typeof data === 'object' ? data : {};
    } catch (e) { return {}; }
  }
  function accessExpired(token, skewSeconds = 30) {
    const c = decodeJwt(token);
    return typeof c.exp === 'number' && (Date.now() / 1000) + skewSeconds >= c.exp;
  }

  // Overlay lifecycle
  function ensureBody(cb) {
    if (document.body) { cb(); return; }
    const t = setInterval(() => {
      if (document.body) { clearInterval(t); cb(); }
    }, 50);
  }

  function fitHost() {
    if (!host) return;
    const vv = window.visualViewport;
    const height = Math.round((vv && vv.height) || window.innerHeight || 0);
    if (height > 0) host.style.setProperty('height', `${height}px`, 'important');
  }

  function bindViewport() {
    if (viewportBound) return;
    viewportBound = true;
    window.addEventListener('resize', fitHost, { passive: true });
    window.addEventListener('orientationchange', fitHost, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', fitHost, { passive: true });
      window.visualViewport.addEventListener('scroll', fitHost, { passive: true });
    }
  }

  function createHost() {
    if (host) return host;
    host = document.createElement('div');
    host.id = 'kompas-ext-root';
    host.setAttribute('data-kompas-ext', '1');
    (document.documentElement || document.body).appendChild(host);
    bindViewport();
    fitHost();
    return host;
  }

  function showOverlay() {
    ensureBody(() => {
      if (iframe) return;
      const h = createHost();
      h.style.display = '';
      fitHost();
      iframe = document.createElement('iframe');
      iframe.id = 'kompas-ext-frame';
      iframe.title = 'Kompas';
      iframe.width = '100%';
      iframe.height = '100%';
      iframe.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen');
      iframe.src = `${EXT_BASE}app/index.html`;
      iframe.addEventListener('load', () => {
        pushSession();
      });
      h.appendChild(iframe);
      document.documentElement.classList.add('kompas-ext-active');
    });
  }

  function removeOverlay() {
    document.documentElement.classList.remove('kompas-ext-active');
    if (iframe) {
      try { iframe.remove(); } catch (e) { /* ignore */ }
      iframe = null;
    }
    if (host) {
      try { host.remove(); } catch (e) { /* ignore */ }
      host = null;
    }
  }

  function showClassicButton() {
    ensureBody(() => {
      if (classicBtn) return;
      classicBtn = document.createElement('button');
      classicBtn.id = 'kompas-ext-classic-btn';
      classicBtn.type = 'button';
      classicBtn.textContent = 'Kompas';
      classicBtn.title = 'Open Kompas';
      classicBtn.addEventListener('click', () => switchToKompas());
      document.documentElement.appendChild(classicBtn);
    });
  }

  function removeClassicButton() {
    if (classicBtn) { try { classicBtn.remove(); } catch (e) { /* ignore */ } classicBtn = null; }
  }

  function switchToClassic() {
    classicMode = true;
    document.documentElement.classList.remove('kompas-ext-active');
    if (iframe) {
      try { iframe.remove(); } catch (e) { /* ignore */ }
      iframe = null;
    }
    if (host) { host.style.display = 'none'; }
    showClassicButton();
  }

  function switchToKompas() {
    classicMode = false;
    invalidSig = '';
    removeClassicButton();
    showOverlay();
    setTimeout(pushSession, 200);
    setTimeout(pushSession, 700);
  }

  function pushSession() {
    if (!iframe || !iframe.contentWindow) return;
    const t = readTokens();
    try {
      iframe.contentWindow.postMessage({ source: 'kompas-ext-content', type: 'session', session: t }, EXT_ORIGIN);
    } catch (e) { /* ignore */ }
  }

  function reply(win, id, ok, payload) {
    if (!win) return;
    try {
      if (ok) win.postMessage({ source: 'kompas-ext-content', type: 'reply', id, ok: true, result: payload }, EXT_ORIGIN);
      else win.postMessage({
        source: 'kompas-ext-content', type: 'reply', id, ok: false,
        error: (payload && payload.error) || 'Request failed',
        code: (payload && payload.code) || 'error',
        status: (payload && payload.status) || 0,
        authExpired: !!(payload && payload.authExpired),
        offline: !!(payload && payload.offline),
      }, EXT_ORIGIN);
    } catch (e) { /* ignore */ }
  }

  function invalidateSession() {
    const sig = tokenSig(readTokens());
    invalidSig = sig || lastSig;
    try {
      if (iframe && iframe.contentWindow) {
        iframe.contentWindow.postMessage({ source: 'kompas-ext-content', type: 'session-expired' }, EXT_ORIGIN);
      }
    } catch (e) { /* ignore */ }
    removeOverlay();
    if (!classicMode) removeClassicButton();
  }

  // Token refresh and year switch
  async function performRefresh(force = false) {
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      const used = readTokens();
      if (!force && used.access && !accessExpired(used.access, 20)) return used;
      if (!used.access && !used.refresh) {
        const err = new Error('Not connected to Edukom.');
        err.authExpired = true;
        throw err;
      }
      const body = {
        accessToken: used.access,
        refreshToken: used.refresh,
        selectedRole: null,
        globalFilters: null,
      };
      let res;
      try {
        res = await fetch(`${API_BASE}/api/Authentication/refreshtoken`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          credentials: 'same-origin',
        });
      } catch (e) {
        const err = new Error('Could not reach Edukom to refresh the session.');
        err.offline = true;
        throw err;
      }
      if (!res.ok) {
        let now = readTokens();
        if (now.access !== used.access && now.access && !accessExpired(now.access, 5)) return now;
        // Another Edukom tab may have rotated the pair at the same moment.
        await new Promise((r) => setTimeout(r, 450));
        now = readTokens();
        if (now.access !== used.access && now.access && !accessExpired(now.access, 5)) return now;
        const err = new Error('Your Edukom session has expired.');
        err.authExpired = true;
        throw err;
      }
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      const access = String((data && (data.accessToken || data.AccessToken)) || '');
      const refresh = String((data && (data.refreshToken || data.RefreshToken)) || '');
      if (!access || !refresh) {
        const err = new Error('Your Edukom session has expired.');
        err.authExpired = true;
        throw err;
      }
      const cur = readTokens();
      if (cur.access === used.access || cur.refresh === used.refresh) writeTokens(access, refresh);
      const session = readTokens();
      lastSig = tokenSig(session);
      invalidSig = '';
      pushSession();
      return session;
    })();
    try { return await refreshPromise; } finally { refreshPromise = null; }
  }

  async function switchYear(yearId, schoolId, registerBookId) {
    const used = readTokens();
    if (!used.access || !used.refresh) {
      const err = new Error('Not connected to Edukom.');
      err.authExpired = true;
      throw err;
    }
    const claims = decodeJwt(used.access);
    const body = {
      accessToken: used.access,
      refreshToken: used.refresh,
      selectedRole: claims.selectedRole || 'Student',
      globalFilters: {
        selectedSchoolYearId: Number(yearId),
        selectedSchoolId: Number(schoolId),
        selectedStudentRegisterBookId: Number(registerBookId),
      },
    };
    let res;
    try {
      res = await fetch(`${API_BASE}/api/Authentication/refreshtoken`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'same-origin',
      });
    } catch (e) {
      const err = new Error('Edukom is unreachable right now.');
      err.offline = true;
      throw err;
    }
    if (!res.ok) {
      let msg = 'Edukom did not switch the school year.';
      try {
        const d = await res.json();
        if (d && (d.message || d.Message)) msg = String(d.message || d.Message);
      } catch (e) { /* ignore */ }
      const err = new Error(msg);
      if (res.status === 401) err.authExpired = true;
      err.status = res.status;
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    const access = String((data && (data.accessToken || data.AccessToken)) || '');
    const refresh = String((data && (data.refreshToken || data.RefreshToken)) || '');
    if (!access || !refresh) throw new Error('Edukom did not return new tokens for the school year.');
    if (String(decodeJwt(access).selectedSchoolYearId) !== String(yearId)) {
      throw new Error('Edukom did not switch the school year.');
    }
    writeTokens(access, refresh);
    const session = readTokens();
    lastSig = tokenSig(session);
    invalidSig = '';
    pushSession();
    return session;
  }

  // Edukom API requests
  function buildUrl(path, params) {
    const base = /^https?:\/\//i.test(path) ? path : `${API_BASE}/${String(path || '').replace(/^\/+/, '')}`;
    let url;
    try { url = new URL(base); } catch (e) { url = new URL(base, API_BASE); }
    if (params && typeof params === 'object') {
      for (const [k, v] of Object.entries(params)) {
        if (v !== null && v !== undefined) url.searchParams.set(k, String(v));
      }
    }
    return url.toString();
  }

  async function readError(res) {
    let text = '';
    try { text = await res.text(); } catch (e) { text = ''; }
    let message = '';
    let code = '';
    try {
      const data = JSON.parse(text);
      if (data && typeof data === 'object') {
        code = String(data.code || data.Code || '');
        message = String(data.message || data.Message || data.error || data.detail || data.title || '');
        if (!message && data.Description) message = String(data.Description);
        if (!message && data.errors && typeof data.errors === 'object') {
          message = Object.values(data.errors).slice(0, 3).map(String).join('; ');
        }
      }
    } catch (e) { message = (text || '').trim().slice(0, 240); }
    if (!message) message = res.statusText || `HTTP ${res.status}`;
    return { message: message.split(/\s+/).join(' ').slice(0, 280), code: code || `http_${res.status}` };
  }

  async function apiRequest(msg) {
    const method = String(msg.method || 'GET').toUpperCase();
    const authenticated = msg.authenticated !== false;
    const timeoutMs = Math.max(2000, (Number(msg.timeout) || 25) * 1000);
    let tok = readTokens();
    let access = tok.access;
    if (authenticated && !access) {
      try { access = (await performRefresh(false)).access; } catch (e) {
        return { ok: false, authExpired: !!(e && e.authExpired), offline: !!(e && e.offline), status: 401, error: e.message };
      }
    }
    const url = buildUrl(msg.path, msg.params);
    let triedRefresh = false;
    while (true) {
      const headers = {
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'sr-Latn-BA,sr;q=0.9,en;q=0.8',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      };
      if (authenticated && access) headers.Authorization = `Bearer ${access}`;
      const opts = { method, headers, credentials: 'same-origin' };
      if (msg.body !== null && msg.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(msg.body);
      }
      const ctl = new AbortController();
      const timer = setTimeout(() => { try { ctl.abort(); } catch (e) { /* ignore */ } }, timeoutMs);
      let res;
      try {
        res = await fetch(url, { ...opts, signal: ctl.signal });
      } catch (e) {
        clearTimeout(timer);
        return { ok: false, offline: true, status: 503, error: 'Edukom is unreachable right now.' };
      }
      clearTimeout(timer);
      if (res.status === 401 && authenticated && !triedRefresh) {
        triedRefresh = true;
        try {
          const fresh = await performRefresh(true);
          access = fresh.access;
          if (access) continue;
        } catch (e) {
          return { ok: false, authExpired: !!(e && e.authExpired), offline: !!(e && e.offline), status: 401, error: e.message || 'Your Edukom session has expired.' };
        }
      }
      if (res.status === 401 && authenticated) {
        invalidateSession();
        return { ok: false, authExpired: true, status: 401, error: 'Your Edukom session has expired.' };
      }
      if (res.status >= 400) {
        const info = await readError(res);
        return { ok: false, status: res.status, code: info.code, error: info.message };
      }
      if (res.status === 204) return { ok: true, status: 204, data: null };
      let text = '';
      try { text = await res.text(); } catch (e) { text = ''; }
      if (!text) return { ok: true, status: res.status, data: null };
      try { return { ok: true, status: res.status, data: JSON.parse(text) }; } catch (e) { return { ok: true, status: res.status, data: text }; }
    }
  }

  async function apiMedia(msg) {
    const path = String(msg.path || '');
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('..') || path.includes('\\')) {
      return { ok: false, status: 400, error: 'Invalid media path.' };
    }
    let access = readTokens().access;
    if (!access) {
      try { access = (await performRefresh(false)).access; } catch (e) {
        return { ok: false, authExpired: !!(e && e.authExpired), offline: !!(e && e.offline), status: 401, error: e.message };
      }
    }
    let tried = false;
    while (true) {
      let res;
      try {
        res = await fetch(`${API_BASE}${path}`, {
          headers: { Authorization: `Bearer ${access}`, Accept: 'image/*,*/*;q=0.8' },
          credentials: 'same-origin',
        });
      } catch (e) {
        return { ok: false, offline: true, status: 503, error: 'Edukom is unreachable right now.' };
      }
      if (res.status === 401 && !tried) {
        tried = true;
        try { access = (await performRefresh(true)).access; continue; } catch (e) {
          return { ok: false, authExpired: !!(e && e.authExpired), offline: !!(e && e.offline), status: 401, error: e.message };
        }
      }
      if (res.status === 401) {
        invalidateSession();
        return { ok: false, authExpired: true, status: 401, error: 'Your Edukom session has expired.' };
      }
      if (!res.ok) {
        const info = await readError(res);
        return { ok: false, status: res.status, code: info.code, error: info.message };
      }
      return { ok: true, buffer: await res.arrayBuffer(), contentType: res.headers.get('content-type') || 'application/octet-stream' };
    }
  }

  // Help desk hub socket
  async function hubHelpdeskSend(payload) {
    let access = readTokens().access;
    if (!access || accessExpired(access, 10)) {
      try { access = (await performRefresh(true)).access; } catch (e) {
        return { ok: false, authExpired: !!(e && e.authExpired), offline: !!(e && e.offline), status: 401, error: e.message };
      }
    }
    const RS = '\x1e';
    const pid = payload && payload.queryProblemId;
    const arg = (v) => (/^\d+$/.test(String(v)) ? parseInt(String(v), 10) : v);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        try { ws.close(); } catch (e) { /* ignore */ }
        resolve(result);
      };
      let ws;
      try {
        ws = new WebSocket(`wss://ucenik.edukom.org/hub/query-problem-conversation?access_token=${encodeURIComponent(access)}`);
      } catch (e) {
        resolve({ ok: false, offline: true, error: 'Help desk hub is unreachable right now.' });
        return;
      }
      const deadline = setTimeout(() => finish({ ok: false, status: 504, error: 'Edukom did not confirm the help desk reply.' }), 14000);
      let handshook = false;
      const inv = `k${Math.random().toString(36).slice(2, 12)}`;
      let joined = false;
      let joinAt = 0;
      ws.onopen = () => {
        try { ws.send(JSON.stringify({ protocol: 'json', version: 1 }) + RS); } catch (e) { /* ignore */ }
      };
      ws.onmessage = (ev) => {
        const raw = typeof ev.data === 'string' ? ev.data : '';
        for (const part of raw.split(RS)) {
          const s = part.trim();
          if (!s) continue;
          let msg = null;
          try { msg = JSON.parse(s); } catch (e) { continue; }
          const type = msg.type;
          if (type === 6) { try { ws.send('{"type":6}' + RS); } catch (e) { /* ignore */ } continue; }
          if (type === 7) { finish({ ok: false, offline: true, error: 'Edukom closed the help desk hub.' }); return; }
          if (!handshook) {
            handshook = true;
            try {
              if (pid !== null && pid !== undefined && pid !== '') ws.send(JSON.stringify({ type: 1, target: 'joinConversation', arguments: [arg(pid)] }) + RS);
              setTimeout(() => {
                if (settled) return;
                try {
                  ws.send(JSON.stringify({ type: 1, target: 'SendMessage', arguments: [payload], invocationId: inv }) + RS);
                } catch (e) { finish({ ok: false, offline: true, error: 'Help desk hub is unreachable right now.' }); }
              }, 250);
            } catch (e) { finish({ ok: false, offline: true, error: 'Help desk hub is unreachable right now.' }); }
            continue;
          }
          if (type === 3 && msg.invocationId === inv) {
            if (msg.error) finish({ ok: false, status: 502, code: 'hub_error', error: String(msg.error).slice(0, 240) || 'Edukom rejected the reply.' });
            else finish({ ok: true, data: { ok: true } });
            return;
          }
        }
      };
      ws.onerror = () => finish({ ok: false, offline: true, error: 'Help desk hub is unreachable right now.' });
      ws.onclose = () => { if (!settled) finish({ ok: false, offline: true, error: 'Help desk hub closed the connection.' }); };
    });
  }

  // Messages from the Kompas page
  window.addEventListener('message', (ev) => {
    const data = ev.data;
    if (!data || data.source !== 'kompas-ext-app') return;
    if (ev.origin !== EXT_ORIGIN) return;
    if (!iframe || ev.source !== iframe.contentWindow) return;
    const win = iframe.contentWindow;
    const id = data.id;
    const type = data.type;
    if (type === 'get-session') {
      reply(win, id, true, readTokens());
      return;
    }
    if (type === 'refresh') {
      performRefresh(Boolean(data.force)).then((session) => reply(win, id, true, session))
        .catch((e) => reply(win, id, false, { error: e.message, authExpired: !!e.authExpired, offline: !!e.offline }));
      return;
    }
    if (type === 'request') {
      apiRequest(data).then((result) => reply(win, id, true, result))
        .catch((e) => reply(win, id, false, { error: e.message || 'Request failed', authExpired: !!e.authExpired, offline: !!e.offline }));
      return;
    }
    if (type === 'media') {
      apiMedia(data).then((result) => {
        if (result && result.buffer) {
          try { win.postMessage({ source: 'kompas-ext-content', type: 'reply', id, ok: true, result }, EXT_ORIGIN, [result.buffer]); }
          catch (e) { reply(win, id, true, result); }
        } else reply(win, id, true, result);
      }).catch((e) => reply(win, id, false, { error: e.message || 'Media failed', authExpired: !!e.authExpired, offline: !!e.offline }));
      return;
    }
    if (type === 'switch-year') {
      switchYear(data.yearId, data.schoolId, data.registerBookId).then((session) => reply(win, id, true, session))
        .catch((e) => reply(win, id, false, { error: e.message, authExpired: !!e.authExpired, offline: !!e.offline, status: e.status || 0 }));
      return;
    }
    if (type === 'hub-helpdesk') {
      hubHelpdeskSend(data.payload).then((result) => reply(win, id, true, result))
        .catch((e) => reply(win, id, false, { error: e.message || 'Hub failed', offline: true }));
      return;
    }
    if (type === 'classic') {
      reply(win, id, true, { ok: true });
      switchToClassic();
      return;
    }
    if (type === 'logout') {
      reply(win, id, true, { ok: true });
      clearTokens();
      invalidSig = '';
      lastSig = '';
      classicMode = false;
      removeClassicButton();
      removeOverlay();
      setTimeout(() => { try { location.reload(); } catch (e) { /* ignore */ } }, 150);
      return;
    }
  });

  // Page state watcher
  function syncState() {
    if (!document.documentElement) return;
    const t = readTokens();
    const sig = tokenSig(t);
    const loggedIn = !!(t.access || t.refresh);
    if (!loggedIn) {
      if (iframe) removeOverlay();
      removeClassicButton();
      classicMode = false;
      lastSig = '';
      invalidSig = '';
      return;
    }
    if (classicMode) {
      if (!classicBtn) showClassicButton();
      return;
    }
    if (invalidSig && sig === invalidSig) {
      if (iframe) removeOverlay();
      return;
    }
    if (!document.body) return;
    if (!iframe) {
      showOverlay();
      lastSig = sig;
    } else if (sig !== lastSig) {
      lastSig = sig;
      pushSession();
    }
  }

  window.addEventListener('storage', () => { try { syncState(); } catch (e) { /* ignore */ } });
  setInterval(() => { try { syncState(); } catch (e) { /* ignore */ } }, 450);
  try { syncState(); } catch (e) { /* ignore */ }
})();
