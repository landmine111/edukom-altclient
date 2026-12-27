// Edukom API client and session bridge; requests go only to ucenik.edukom.org.

import { decodeJwtClaims } from './normalize.js';

export const EDUKOM_BASE = 'https://ucenik.edukom.org';

export class KompasError extends Error {
  constructor(message, code = 'error', status = 0) {
    super(message || 'Error');
    this.name = 'KompasError';
    this.code = code;
    this.status = status;
  }
}
export class AuthExpiredError extends KompasError {
  constructor(message = 'Your Edukom session has expired.') {
    super(message, 'session_expired', 401);
    this.authExpired = true;
  }
}
export class OfflineError extends KompasError {
  constructor(message = 'Edukom is unreachable right now.') {
    super(message, 'offline', 503);
    this.offline = true;
    this.network = true;
  }
}
export class EdukomError extends KompasError {
  constructor(message, status = 0, code = '') {
    super(message, code || (status ? `http_${status}` : 'error'), status || 502);
    this.upstreamStatus = status;
  }
}

function cleanParams(params) {
  if (!params) return null;
  const out = {};
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined) out[k] = v;
  return Object.keys(out).length ? out : null;
}

function errorFromResponse(status, bodyText) {
  let message = '';
  let code = '';
  try {
    const data = JSON.parse(bodyText);
    if (data && typeof data === 'object') {
      code = String(data.code || data.Code || '');
      message = String(data.message || data.Message || data.error || data.detail || data.title || '');
      if (!message && data.Description) message = String(data.Description);
      if (!message && data.errors && typeof data.errors === 'object') {
        message = Object.values(data.errors).slice(0, 3).map(String).join('; ');
      }
    }
  } catch (e) {
    message = (bodyText || '').trim().slice(0, 240);
  }
  if (!message) message = `HTTP ${status}`;
  message = message.split(/\s+/).join(' ').slice(0, 280);
  return { message, code: code || `http_${status}` };
}

export class KompasSession {
  constructor() {
    this.isOverlay = typeof window !== 'undefined' && window.parent && window.parent !== window;
    this.tokens = { access: '', refresh: '' };
    this._pending = new Map();
    this._seq = 0;
    this._listeners = [];
    this.onAuthExpired = null;
    window.addEventListener('message', (ev) => {
      const data = ev.data;
      if (!data || data.source !== 'kompas-ext-content') return;
      if (this.isOverlay && ev.source !== window.parent) return;
      if (data.type === 'session') {
        this._setTokens(data.session || data);
      } else if (data.type === 'reply' && data.id != null) {
        const p = this._pending.get(data.id);
        if (p) {
          this._pending.delete(data.id);
          clearTimeout(p.timer);
          if (data.ok) p.resolve(data.result);
          else p.reject(Object.assign(new Error(data.error || 'Request failed'), {
            code: data.code || 'error', status: data.status || 0,
            authExpired: !!data.authExpired, offline: !!data.offline,
          }));
        }
      }
    });
  }

  _setTokens(session) {
    const prev = this.tokens.access;
    this.tokens = {
      access: String((session && (session.access || session.accessToken)) || ''),
      refresh: String((session && (session.refresh || session.refreshToken)) || ''),
    };
    if (this.tokens.access && this.tokens.access !== prev) {
      try { localStorage.setItem('kompas.session', JSON.stringify(this.tokens)); } catch (e) { /* ignore */ }
      for (const fn of this._listeners) { try { fn(this.tokens); } catch (e) { /* ignore */ } }
    }
  }

  onTokens(fn) { if (typeof fn === 'function') this._listeners.push(fn); }

  async init() {
    if (this.isOverlay) {
      const sub = await this.ask({ type: 'get-session' }, 12000).catch(() => null);
      if (sub && (sub.access || sub.accessToken)) this._setTokens(sub);
      return;
    }
    try {
      const raw = localStorage.getItem('kompas.session');
      if (raw) {
        const t = JSON.parse(raw);
        this.tokens = { access: String(t.access || ''), refresh: String(t.refresh || '') };
      }
    } catch (e) { /* ignore */ }
  }

  hasTokens() { return !!(this.tokens.access || this.tokens.refresh); }

  claims() { return decodeJwtClaims(this.tokens.access); }

  accessExpired(skewSeconds = 60) {
    const c = this.claims();
    if (typeof c.exp === 'number') return (Date.now() / 1000) + skewSeconds >= c.exp;
    return false;
  }

  ask(msg, timeoutMs = 35000) {
    if (!this.isOverlay) return Promise.reject(new Error('No Edukom page bridge available.'));
    const id = `r${++this._seq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending.delete(id);
        reject(Object.assign(new Error('The Edukom page did not answer in time.'), { code: 'timeout', offline: true }));
      }, timeoutMs);
      this._pending.set(id, { resolve, reject, timer });
      try {
        window.parent.postMessage({ source: 'kompas-ext-app', id, ...msg }, EDUKOM_BASE);
      } catch (e) {
        clearTimeout(timer);
        this._pending.delete(id);
        reject(e);
      }
    });
  }

  _saveLocal() {
    try { localStorage.setItem('kompas.session', JSON.stringify(this.tokens)); } catch (e) { /* ignore */ }
  }

  async _directRefresh(extraBody = null) {
    const access = this.tokens.access;
    const refresh = this.tokens.refresh;
    if (!access || !refresh) throw new AuthExpiredError('Not connected to Edukom.');
    const body = {
      accessToken: access,
      refreshToken: refresh,
      selectedRole: extraBody && extraBody.selectedRole != null ? extraBody.selectedRole : null,
      globalFilters: extraBody && extraBody.globalFilters ? extraBody.globalFilters : null,
    };
    let res;
    try {
      res = await fetch(`${EDUKOM_BASE}/api/Authentication/refreshtoken`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new OfflineError('Edukom is unreachable right now.');
    }
    if (!res.ok) {
      throw new AuthExpiredError('Your Edukom session has expired.');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    const nextAccess = String((data && (data.accessToken || data.AccessToken)) || '');
    const nextRefresh = String((data && (data.refreshToken || data.RefreshToken)) || '');
    if (!nextAccess || !nextRefresh) throw new AuthExpiredError('Your Edukom session has expired.');
    this.tokens = { access: nextAccess, refresh: nextRefresh };
    this._saveLocal();
    return this.tokens;
  }

  async getAccessToken() {
    if (!this.tokens.access) {
      if (this.isOverlay) {
        if (!this.tokens.refresh) throw new AuthExpiredError('Not connected to Edukom.');
        // Ask the overlay page to refresh with its current token pair.
        const res = await this.ask({ type: 'refresh' }, 30000).catch((e) => { throw new AuthExpiredError(e.message); });
        this._setTokens(res);
        return this.tokens.access;
      }
      if (this.tokens.refresh) { await this.refresh(); return this.tokens.access; }
      throw new AuthExpiredError('Not connected to Edukom.');
    }
    if (this.accessExpired()) {
      if (this.isOverlay) {
        // Overlay requests are authorized by the page bridge.
        return this.tokens.access;
      }
      await this.refresh();
    }
    return this.tokens.access;
  }

  async refresh() {
    if (this.isOverlay) {
      try {
        const res = await this.ask({ type: 'refresh' }, 30000);
        this._setTokens(res);
        return this.tokens;
      } catch (e) {
        if (e && e.authExpired) throw new AuthExpiredError(e.message);
        if (e && e.offline) throw new OfflineError(e.message);
        throw new AuthExpiredError(e && e.message);
      }
    }
    return this._directRefresh(null);
  }

  async switchYear(yearId, schoolId, registerBookId) {
    if (this.isOverlay) {
      const res = await this.ask({ type: 'switch-year', yearId, schoolId, registerBookId }, 40000);
      this._setTokens(res);
      return this.tokens;
    }
    const claims = this.claims();
    return this._directRefresh({
      selectedRole: claims.selectedRole || 'Student',
      globalFilters: {
        selectedSchoolYearId: Number(yearId),
        selectedSchoolId: Number(schoolId),
        selectedStudentRegisterBookId: Number(registerBookId),
      },
    });
  }

  async logout() {
    if (this.isOverlay) {
      try { await this.ask({ type: 'logout' }, 8000); } catch (e) { /* ignore */ }
    }
    this.tokens = { access: '', refresh: '' };
    try { localStorage.removeItem('kompas.session'); } catch (e) { /* ignore */ }
  }
}

export class EdukomClient {
  constructor(session) {
    this.session = session;
  }

  async request(method, path, { params = null, body = null, timeout = 25, authenticated = true } = {}) {
    const methodUp = String(method || 'GET').toUpperCase();
    if (this.session.isOverlay) {
      let res;
      try {
        res = await this.session.ask({
          type: 'request', method: methodUp, path, params: cleanParams(params), body, timeout, authenticated,
        }, Math.max(4000, (timeout + 5) * 1000));
      } catch (e) {
        if (e && e.authExpired) throw new AuthExpiredError(e.message);
        if (e && e.offline) throw new OfflineError(e.message);
        throw new EdukomError(e && e.message || 'Edukom request failed', 502, 'bridge_error');
      }
      if (res && res.authExpired) throw new AuthExpiredError(res.error || 'Your Edukom session has expired.');
      if (res && res.offline) throw new OfflineError(res.error || 'Edukom is unreachable right now.');
      if (!res || !res.ok) throw new EdukomError((res && res.error) || 'Edukom request failed', (res && res.status) || 502, (res && res.code) || 'upstream_error');
      return res.data === undefined ? null : res.data;
    }
    // Direct fetch from the standalone extension page.
    const url = new URL(path.startsWith('http') ? path : `${EDUKOM_BASE}/${String(path).replace(/^\/+/, '')}`);
    const cp = cleanParams(params);
    if (cp) for (const [k, v] of Object.entries(cp)) url.searchParams.set(k, String(v));
    let token = '';
    if (authenticated) token = await this.session.getAccessToken();
    let triedRefresh = false;
    while (true) {
      const headers = {
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'sr-Latn-BA,sr;q=0.9,en;q=0.8',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      const opts = { method: methodUp, headers };
      if (body !== null && body !== undefined) {
        headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }
      let res;
      try {
        res = await fetch(url.toString(), opts);
      } catch (e) {
        throw new OfflineError('Edukom is unreachable right now.');
      }
      if (res.status === 401 && authenticated && !triedRefresh) {
        triedRefresh = true;
        token = (await this.session.refresh()).access;
        continue;
      }
      if (res.status === 401 && authenticated) throw new AuthExpiredError();
      if (res.status >= 400) {
        const text = await res.text().catch(() => '');
        const { message, code } = errorFromResponse(res.status, text);
        throw new EdukomError(message, res.status, code);
      }
      if (res.status === 204) return null;
      const text = await res.text().catch(() => '');
      if (!text) return null;
      try { return JSON.parse(text); } catch (e) { return text; }
    }
  }

  get(path, params = null, opts = {}) {
    return this.request('GET', path, { params, ...opts });
  }
  post(path, body = null, opts = {}) {
    return this.request('POST', path, { body, ...opts });
  }
  put(path, body = null, opts = {}) {
    return this.request('PUT', path, { body, ...opts });
  }

  async getBytes(path, timeout = 15) {
    if (this.session.isOverlay) {
      let res;
      try {
        res = await this.session.ask({ type: 'media', path, timeout }, Math.max(8000, (timeout + 5) * 1000));
      } catch (e) {
        if (e && e.authExpired) throw new AuthExpiredError(e.message);
        if (e && e.offline) throw new OfflineError(e.message);
        throw new EdukomError(e && e.message || 'Media request failed', 502, 'bridge_error');
      }
      if (res && res.authExpired) throw new AuthExpiredError(res.error || 'Your Edukom session has expired.');
      if (res && res.offline) throw new OfflineError(res.error || 'Edukom is unreachable right now.');
      if (!res || !res.ok) throw new EdukomError((res && res.error) || 'Media request failed', (res && res.status) || 502, (res && res.code) || 'upstream_error');
      return { buffer: res.buffer, contentType: res.contentType || 'application/octet-stream' };
    }
    let token = await this.session.getAccessToken();
    let tried = false;
    while (true) {
      let res;
      try {
        res = await fetch(`${EDUKOM_BASE}/${String(path).replace(/^\/+/, '')}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'image/*,*/*;q=0.8' },
        });
      } catch (e) {
        throw new OfflineError('Edukom is unreachable right now.');
      }
      if (res.status === 401 && !tried) { tried = true; token = (await this.session.refresh()).access; continue; }
      if (res.status === 401) throw new AuthExpiredError();
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const { message, code } = errorFromResponse(res.status, text);
        throw new EdukomError(message, res.status, code);
      }
      return { buffer: await res.arrayBuffer(), contentType: res.headers.get('content-type') || 'application/octet-stream' };
    }
  }

  async hubHelpdeskSend(payload) {
    if (this.session.isOverlay) {
      let res;
      try {
        res = await this.session.ask({ type: 'hub-helpdesk', payload }, 30000);
      } catch (e) {
        if (e && e.offline) throw new OfflineError(e.message);
        throw new EdukomError(e && e.message || 'Help desk hub is unreachable.', 502, 'hub_error');
      }
      if (res && res.authExpired) throw new AuthExpiredError(res.error || 'Your Edukom session has expired.');
      if (res && res.offline) throw new OfflineError(res.error || 'Help desk hub is unreachable.');
      if (!res || !res.ok) throw new EdukomError((res && res.error) || 'Edukom rejected the reply.', (res && res.status) || 502, (res && res.code) || 'hub_error');
      return res.data || { ok: true };
    }
    throw new EdukomError('Help desk replies need the Edukom page overlay.', 502, 'realtime_disabled');
  }
}
