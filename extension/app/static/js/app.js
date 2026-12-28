// Frontend controller for the extension: state, routing, sync, and actions.
import { t, getLang, setLang, locale } from './i18n.js';
import { icon, logoMark } from './icons.js';
import * as U from './util.js';
import { api } from './api.js';
import { renderApp, renderLogin, renderToasts } from './views/shell.js';
import { pendingActive, errText, changeInfo, notifInfo, PAGE_META } from './views/common.js';

const LS_SETTINGS = 'kompas.settings';
const LS_STATE = 'kompas.lastState';
const LS_OUTBOX = 'kompas.outbox';
const LS_THREADS = 'kompas.threads';

const DEFAULTS = { theme: 'system', lang: 'sr', script: 'latin', notify: false, autoSync: true, syncInterval: null, textSize: 'normal' };

function freshHelp() {
  return {
    tab: 'problems', items: null, loading: false, error: null, fetchedAt: null, cached: false, offline: false,
    faq: null, faqLoading: false, faqError: null, faqFetchedAt: null, faqCached: false, faqOffline: false, faqQuery: '',
    selectedId: null, problem: null, problemLoading: false, problemError: null,
    messages: [], messagesLoading: false, messagesError: null,
    formOpen: false, formType: 1, formTitle: '', formContext: '', submitting: false, formError: null,
    formFiles: [], replyDraft: '', replying: false, replyError: null
  };
}

function loadThreadCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_THREADS) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (e) { return {}; }
}

const threadCache = loadThreadCache();

function cacheThread(id, messages, fetchedAt) {
  const key = String(id);
  if (!key) return;
  threadCache[key] = { messages: Array.isArray(messages) ? messages : [], fetchedAt: fetchedAt || new Date().toISOString() };
  const keys = Object.keys(threadCache);
  if (keys.length > 40) {
    keys.sort((a, b) => String(threadCache[b].fetchedAt || '').localeCompare(String(threadCache[a].fetchedAt || '')));
    for (const old of keys.slice(40)) delete threadCache[old];
  }
  try { localStorage.setItem(LS_THREADS, JSON.stringify(threadCache)); } catch (e) { /* quota */ }
}

function loadOutbox() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_OUTBOX) || '[]');
    return Array.isArray(raw) ? raw.filter((o) => o && o.id && o.convId != null && typeof o.content === 'string' && o.content) : [];
  } catch (e) { return []; }
}

function loadLocal() {
  let raw = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}');
    raw = parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) { raw = {}; }
  const local = { ...DEFAULTS, ...raw };
  if (local.lang !== 'en' && local.lang !== 'sr') local.lang = 'sr';
  if (local.script === 'original') local.script = 'cyrillic';
  if (local.script !== 'cyrillic') local.script = 'latin';
  return local;
}

function saveLocal() {
  try { localStorage.setItem(LS_SETTINGS, JSON.stringify(app.local)); } catch (e) { /* ignore */ }
}

const now0 = new Date();
const app = {
  state: null,
  route: 'overview',
  local: loadLocal(),
  theme: 'light',
  themeIsDark: false,
  ui: {
    gradesSem: 'all', gradesSort: 'default', showPastExams: false,
    selectedConv: null, convSearch: '', drafts: {},
    annTab: 'active', annOpen: null, annLoading: false,
    weekStart: U.localDateStr(U.mondayOf(now0)),
    scheduleDay: null,
    plannerTarget: 4.5, plannerOpen: false, compareOpen: false,
    bannerDismissed: null,
    absYear: now0.getFullYear(), absMonth: now0.getMonth() + 1, absSelectedDay: null,
    calYear: now0.getFullYear(), calMonth: now0.getMonth() + 1, calSelectedDay: null,
    notifOpen: false, moreOpen: false, yearOpen: false, loginScreen: false
  },
  compare: { loading: false, data: null, error: null },
  realtime: { es: null, connected: false },
  _rtQueue: {},
  _threadPollDelay: 10000,
  _nextThreadPollAt: 0,
  _quietToasts: {},
  _lastBadge: -1,
  switchingYear: false,
  authPending: null,
  loginError: null,
  syncing: false,
  syncJob: null,
  sendingMessage: false,
  sendingOutboxId: null,
  outbox: loadOutbox(),
  help: freshHelp(),
  thread: { id: null, messages: [], loading: false, error: null, errorCode: null, fetchedAt: null, cached: false, offline: false },
  weekCache: {},
  absCache: {},
  calLoaded: {},
  calLoading: null,
  toasts: [],
  modal: null,
  snapshotOnly: false,
  offlineRequest: false,
  notifPermission: 'default',
  installPrompt: null,
  isStandalone: false,
  settingsError: null,
  _authTimer: null,
  _authPolling: false,
  _externalWatch: false,
  _lastThreadScrollKey: null,
  _lastFocus: null,
  _lastRenderRoute: null,
  _threadRefreshing: false,
  _flushingOutbox: false,
  _updateToastShown: false,
  _renderedOverlay: null,
  _overlayOpener: null
};

if (app.local.lang) setLang(app.local.lang);

// Theme
function resolvedTheme() {
  const pref = app.local.theme || 'system';
  if (pref === 'light' || pref === 'dark') return pref;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme() {
  const theme = resolvedTheme();
  app.theme = theme;
  app.themeIsDark = theme === 'dark';
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0e17' : '#f4f1ea');
  applyTextSize();
}

function applyTextSize() {
  try { document.documentElement.dataset.textSize = app.local.textSize || 'normal'; } catch (e) { /* ignore */ }
}

function syncIntervalMinutes() {
  const local = Number(app.local.syncInterval);
  if (local && local > 0) return local;
  return (app.state && app.state.config && app.state.config.sync_interval_minutes) || 10;
}

function toggleTheme() {
  app.local.theme = app.themeIsDark ? 'light' : 'dark';
  saveLocal();
  applyTheme();
  render();
}

function setHtml(el, html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  el.replaceChildren(...Array.from(doc.body.childNodes));
}

// Toasts
function paintToasts() {
  const root = document.getElementById('toasts-root');
  if (!root) return;
  const html = renderToasts(app).replace(/^<div class="toasts" id="toasts">/, '').replace(/<\/div>$/, '');
  setHtml(root, html);
  if (root.childElementCount) root.classList.add('has-toasts'); else root.classList.remove('has-toasts');
}

function toast(message, type = 'info', timeout = 4400, action = null) {
  if (!message) return;
  // Skip repeated identical toasts, e.g. while offline.
  if (!action && app.toasts.some((x) => x.message === message && x.type === type)) return;
  const id = U.uid('t');
  app.toasts.push({ id, message, type, action: action || null });
  if (app.toasts.length > 4) app.toasts.shift();
  paintToasts();
  setTimeout(() => {
    app.toasts = app.toasts.filter((x) => x.id !== id);
    paintToasts();
  }, timeout);
}

function quietToast(key, message, type = 'warn', cooldown = 90000) {
  if (!message) return;
  const now = Date.now();
  const quiet = (app._quietToasts = app._quietToasts || {});
  if (now - (quiet[key] || 0) < cooldown) return;
  quiet[key] = now;
  toast(message, type);
}

function dismissToast(id) {
  app.toasts = app.toasts.filter((x) => x.id !== id);
  paintToasts();
}

// Helpers
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

function keyOf(y, m) { return `${y}-${String(m).padStart(2, '0')}`; }
function currentMonday() { return U.localDateStr(U.mondayOf(new Date())); }
function absKeyOf(y, m) { return `${y}-${m}`; }
function scriptIsLatin() {
  return getLang() === 'sr' && app.local.script !== 'cyrillic';
}

function handleError(e, fallbackKey = 'common.error') {
  if (!e) { quietToast(fallbackKey, t(fallbackKey), 'error'); return; }
  if (e.network || e.code === 'offline') {
    app.offlineRequest = true;
    quietToast('offline', t('err.network'), 'warn', 90000);
  }
  else if (e.code === 'session_expired' || e.status === 401) { toast(t('err.session_expired'), 'error'); if (app.state) app.state.auth.expired = true; }
  else toast(e.message || t(fallbackKey), 'error');
}

// State
function seedCaches(s) {
  const data = s.data || {};
  const resMeta = s.resources || {};
  if (data.schedule && data.schedule.weekStart) {
    const ws = data.schedule.weekStart;
    const fetchedAt = (resMeta.schedule && resMeta.schedule.fetched_at) || null;
    const existing = app.weekCache[ws];
    if (!existing || (fetchedAt && (!existing.fetchedAt || fetchedAt > existing.fetchedAt))) {
      app.weekCache[ws] = { week: data.schedule, fetchedAt, cached: false, offline: false, error: null, loading: !!(existing && existing.loading) };
    }
  }
  if (Array.isArray(data.absenceCalendar) && resMeta.absences_calendar && resMeta.absences_calendar.fetched_at) {
    const now = new Date();
    const key = keyOf(now.getFullYear(), now.getMonth() + 1);
    const fetchedAt = resMeta.absences_calendar.fetched_at;
    const existing = app.absCache[key];
    if (!existing || (fetchedAt && (!existing.fetchedAt || fetchedAt > existing.fetchedAt))) {
      app.absCache[key] = { items: data.absenceCalendar, fetchedAt, cached: false, offline: false, error: null, loading: !!(existing && existing.loading) };
    }
  }
}

function applyState(s) {
  const wasAuthenticated = !!(app.state && app.state.authenticated);
  app.state = s;
  try { localStorage.setItem(LS_STATE, JSON.stringify(s)); } catch (e) { /* ignore */ }
  seedCaches(s);
  if (s.lastSync && (s.lastSync.status === 'ok' || s.lastSync.status === 'partial')) app.offlineRequest = false;
  if (s.auth && s.auth.pending && pendingActive(s.auth.pending)) {
    if (!app.authPending) app.authPending = s.auth.pending;
  }
  if (s.authenticated) {
    app.authPending = null;
    app.ui.loginScreen = false;
    if (!wasAuthenticated) app.modal = null;
    if (s.lastSync && (s.lastSync.status === 'ok' || s.lastSync.status === 'partial')) app.ui.bannerDismissed = null;
    if (app.outbox.length) setTimeout(() => flushOutbox(), 500);
    setupRealtime();
  } else {
    closeRealtime();
  }
  updateAppBadge();
}

function updateAppBadge() {
  const n = Math.max(0, Number((app.state && app.state.data && app.state.data.messages && app.state.data.messages.unreadTotal) || 0));
  if (app._lastBadge === n) return;
  app._lastBadge = n;
  try {
    if (n > 0 && typeof navigator.setAppBadge === 'function') navigator.setAppBadge(n).catch(() => {});
    else if (typeof navigator.clearAppBadge === 'function') navigator.clearAppBadge().catch(() => {});
  } catch (e) { /* ignore */ }
}

// Realtime
function closeRealtime() {
  if (app.realtime.es) {
    try { app.realtime.es.close(); } catch (e) { /* ignore */ }
    app.realtime.es = null;
  }
  app.realtime.connected = false;
}

function setupRealtime() {
  const s = app.state;
  if (!s || !s.authenticated || !s.config || s.config.realtime_enabled === false) { closeRealtime(); return; }
  if (app.realtime.es || typeof EventSource === 'undefined') return;
  try {
    const es = new EventSource(U.appUrl('/api/realtime/events'));
    app.realtime.es = es;
    es.onopen = () => { app.realtime.connected = true; };
    es.addEventListener('hello', () => { app.realtime.connected = true; });
    es.onerror = () => { app.realtime.connected = false; };
    es.onmessage = (ev) => {
      let msg = null;
      try { msg = JSON.parse(ev.data || '{}'); } catch (e) { return; }
      if (msg && msg.type === 'hub') onRealtimeHubEvent(msg);
    };
  } catch (e) { /* ignore */ }
}

function onRealtimeHubEvent(msg) {
  if (msg.hub === 'notifications') scheduleRealtimeRefresh('state', 500);
  else if (msg.hub === 'conversation' && msg.event === 'newMessage') scheduleRealtimeRefresh('messages', 300);
  else if (msg.hub === 'helpdesk' && msg.event === 'newMessage') scheduleRealtimeRefresh('helpdesk', 300);
}

function scheduleRealtimeRefresh(kind, delay) {
  if (app._rtQueue[kind]) return;
  app._rtQueue[kind] = true;
  setTimeout(async () => {
    delete app._rtQueue[kind];
    if (!app.state || !app.state.authenticated) return;
    try {
      if (kind === 'messages') {
        await refreshState({ silent: true });
        if (app.route === 'messages') {
          if (app.ui.selectedConv != null) await refreshOpenThreadSilently(true);
          render();
        } else if (app.route === 'overview') {
          render();
        }
      } else if (kind === 'helpdesk') {
        if (app.route !== 'helpdesk') return;
        const h = app.help;
        if (h.selectedId != null) {
          const pid = h.selectedId;
          try {
            const res = await api.helpProblemMessages(pid, 0, 50, 1);
            if (String(app.help.selectedId) === String(pid)) {
              h.messages = res.messages || [];
              h.messagesLoading = false;
              h.messagesError = res.error || null;
              render();
            }
          } catch (e) { /* keep */ }
        }
        if (h.items != null) loadHelpProblems({ silent: true });
      } else {
        await refreshState({ silent: true });
        render();
      }
    } catch (e) { /* ignore */ }
  }, delay);
}

function ensureGradesCompare() {
  if (app.compare.loading) return;
  app.compare.loading = true;
  api.gradesCompare()
    .then((res) => { app.compare.data = res && Array.isArray(res.years) ? res.years : []; app.compare.error = null; })
    .catch((e) => { app.compare.error = (e && e.message) || 'error'; })
    .then(() => {
      app.compare.loading = false;
      if (app.route === 'grades') render();
    });
}

let prefetching = false;
async function prefetchThreads() {
  if (prefetching || !app.state || !app.state.authenticated) return;
  if (app.snapshotOnly || app.offlineRequest) return;
  if (navigator.connection && navigator.connection.saveData) return;
  const convs = (app.state.data && app.state.data.messages && app.state.data.messages.conversations) || [];
  const now = Date.now();
  const todo = convs.filter((c) => {
    const cached = threadCache[String(c.conversationId)];
    return !cached || now - (U.parseDate(cached.fetchedAt)?.getTime() || 0) > 6 * 3600 * 1000;
  }).slice(0, 15);
  if (!todo.length) return;
  prefetching = true;
  try {
    for (const c of todo) {
      const cid = String(c.conversationId);
      try {
        const res = await api.thread(cid, 1);
        if (res && Array.isArray(res.messages)) cacheThread(cid, res.messages, res.fetchedAt || res.fetched_at || null);
      } catch (e) {
        if (e && (e.network || e.code === 'offline')) break;
      }
      await sleep(300);
    }
  } finally { prefetching = false; }
}

async function refreshState({ silent = false } = {}) {
  try {
    const s = await api.state();
    app.snapshotOnly = false;
    app.offlineRequest = false;
    applyState(s);
    if (!silent) render();
    maybeWatchExternalSync();
    return s;
  } catch (e) {
    if (!app.state) {
      try {
        const raw = localStorage.getItem(LS_STATE);
        if (raw) {
          app.state = JSON.parse(raw);
          app.snapshotOnly = true;
          render();
          return app.state;
        }
      } catch (err) { /* ignore */ }
    }
    if (!silent) app.offlineRequest = true;
    return null;
  }
}

// Rendering
function captureFocus() {
  const active = document.activeElement;
  if (!active) return null;
  const root = document.getElementById('app');
  if (!root || !root.contains(active)) return null;
  const tag = active.tagName;
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') return null;
  return {
    id: active.id || null,
    dataInput: active.dataset ? active.dataset.input || null : null,
    start: typeof active.selectionStart === 'number' ? active.selectionStart : null,
    end: typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
    scrollTop: active.scrollTop
  };
}

function restoreFocus(info) {
  if (!info) return;
  let el = null;
  if (info.id) el = document.getElementById(info.id);
  if (!el && info.dataInput) el = document.querySelector(`[data-input="${info.dataInput}"]`);
  if (!el) return;
  try {
    el.focus({ preventScroll: true });
    if (info.start !== null && typeof el.setSelectionRange === 'function') {
      const len = String(el.value || '').length;
      el.setSelectionRange(Math.min(info.start, len), Math.min(info.end === null ? info.start : info.end, len));
    }
    if (typeof info.scrollTop === 'number') el.scrollTop = info.scrollTop;
  } catch (e) { /* ignore */ }
}

function splashHtml() {
  return `<div class="splash">
    <div class="splash-logo">${logoMark('')}</div>
    <div class="splash-name">Kompas</div>
    <div class="splash-sub">${U.esc(t('brand.tagline'))}</div>
    <div class="splash-load"><span class="spinner"></span> ${U.esc(t('common.loading'))}</div>
  </div>`;
}

function autoGrowTextarea(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 160) + 'px';
}

function mountPage() {
  const route = app.route;
  if (route === 'messages') {
    const ta = document.getElementById('composer-input');
    if (ta) autoGrowTextarea(ta);
    const tb = document.getElementById('thread-body');
    if (tb && app.thread && app.thread.id && String(app.ui.selectedConv) === String(app.thread.id)) {
      const count = (app.thread.messages || []).length;
      const pending = outboxFor(app.thread.id).length;
      const key = `${app.thread.id}:${count}:${pending}:${app.thread.loading ? 'l' : 'd'}`;
      if (key !== app._lastThreadScrollKey) {
        app._lastThreadScrollKey = key;
        tb.scrollTop = tb.scrollHeight;
      }
    }
  }
}

function overlayId(name) {
  if (name === 'modal') return 'modal-card';
  if (name === 'notif') return 'notif-pop';
  if (name === 'year') return 'year-pop';
  if (name === 'more') return 'more-sheet';
  return null;
}

function activeOverlay() {
  if (app.modal) return 'modal';
  if (app.ui.notifOpen) return 'notif';
  if (app.ui.yearOpen) return 'year';
  if (app.ui.moreOpen) return 'more';
  return null;
}

function focusKey(el) {
  if (!el || el === document.body) return null;
  if (el.id) return { el, selector: `#${el.id}` };
  const d = el.dataset || {};
  if (d.action) {
    let selector = `[data-action="${d.action}"]`;
    if (d.id != null && d.id !== '') selector += `[data-id="${d.id}"]`;
    return { el, selector };
  }
  if (d.route) return { el, selector: `[data-route="${d.route}"]` };
  return { el, selector: null };
}

function render(opts = {}) {
  const root = document.getElementById('app');
  if (!root) return;
  const s = app.state;
  const focusInfo = captureFocus();
  const scrollY = window.scrollY;
  const prevRoute = app._lastRenderRoute;
  const prevOverlay = app._renderedOverlay || null;

  if (!s) {
    setHtml(root, splashHtml());
    paintToasts();
    return;
  }

  const showLogin = (!s.authenticated && (!s.hasData || app.ui.loginScreen || app.authPending || (s.auth && s.auth.pending)));
  document.documentElement.dataset.view = showLogin ? 'login' : (app.route || 'overview');
  const nextOverlay = showLogin ? null : activeOverlay();
  if (nextOverlay && !prevOverlay) app._overlayOpener = focusKey(document.activeElement);

  if (showLogin) {
    setHtml(root, `<div class="view-login">${renderLogin(app)}</div>`);
  } else {
    setHtml(root, renderApp(app));
    // Animate only on real route changes.
    if (prevRoute !== app.route) {
      const ps = root.querySelector('.page-stack');
      if (ps) ps.classList.add('page-enter');
    }
  }
  if (scriptIsLatin()) U.applyScript(root, true);
  restoreFocus(focusInfo);
  if (nextOverlay) {
    // Move focus into an open overlay.
    const box = document.getElementById(overlayId(nextOverlay));
    const lost = !box || !box.contains(document.activeElement);
    if (box && (nextOverlay !== prevOverlay || lost)) {
      try { box.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  } else if (prevOverlay && !showLogin && prevRoute === app.route) {
    // Return focus to the opener after closing.
    const op = app._overlayOpener;
    app._overlayOpener = null;
    let target = op && op.el && op.el.isConnected ? op.el : null;
    if (!target && op && op.selector) {
      try { target = document.querySelector(op.selector); } catch (e) { target = null; }
    }
    if (target) { try { target.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  } else if (!nextOverlay) {
    app._overlayOpener = null;
  }
  app._renderedOverlay = nextOverlay;

  if (!showLogin) mountPage();
  paintToasts();
  updateAppBadge();
  if (!showLogin && app.state && app.state.authenticated) setupRealtime();
  else if (showLogin) closeRealtime();

  app._lastRenderRoute = app.route;
  const routeChanged = prevRoute !== null && prevRoute !== app.route;
  if (opts.resetScroll || routeChanged) window.scrollTo(0, 0);
  else window.scrollTo(0, scrollY);
}

// Routing
function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '');
  const parts = raw.split('/');
  const route = PAGE_META[parts[0]] ? parts[0] : 'overview';
  let param = null;
  if (parts[1]) {
    try { param = decodeURIComponent(parts[1]); } catch (e) { param = parts[1]; }
  }
  return { route, param };
}

function navigate(route, params = {}) {
  if (!PAGE_META[route]) route = 'overview';
  const target = '#/' + route + (params.id != null ? '/' + encodeURIComponent(params.id) : '');
  if (location.hash === target) {
    handleRoute();
  } else {
    location.hash = target;
  }
}

function handleRoute() {
  const { route, param } = parseHash();
  const prev = app.route;
  app.route = route;
  app.ui.notifOpen = false;
  app.ui.moreOpen = false;
  app.ui.yearOpen = false;
  onRouteEnter(param, prev !== route);
  render({ resetScroll: prev !== route });
}

function onRouteEnter(param = null, changed = true) {
  if (!app.state) return;
  if (app.route === 'messages') {
    const all = (app.state.data.messages && app.state.data.messages.conversations) || [];
    if (param != null) {
      if (String(app.ui.selectedConv) !== String(param) || String(app.thread.id) !== String(param) || !app.thread.messages.length) {
        openConversation(param, { push: false });
      }
    } else if (app.ui.selectedConv != null) {
      const sel = String(app.ui.selectedConv);
      if (String(app.thread.id) !== sel && !app.thread.loading) openConversation(sel, { push: false });
    } else if (window.innerWidth >= 860 && all.length) {
      openConversation(all[0].conversationId, { push: false });
    }
    setTimeout(() => prefetchThreads(), 500);
    return;
  }
  if (app.route === 'grades') {
    if (app.ui.compareOpen && !app.compare.data && !app.compare.loading && !app.compare.error) ensureGradesCompare();
    return;
  }
  if (app.route === 'schedule') {
    const ws = app.ui.weekStart || currentMonday();
    app.ui.weekStart = ws;
    const existing = app.weekCache[ws];
    if (!existing || !existing.loading) loadScheduleWeek(ws, { force: true, silent: !!(existing && existing.week && existing.week.hasData) });
    return;
  }
  if (app.route === 'absences') {
    const now = new Date();
    if (app.ui.absYear == null || app.ui.absMonth == null) { app.ui.absYear = now.getFullYear(); app.ui.absMonth = now.getMonth() + 1; }
    const y = app.ui.absYear, m = app.ui.absMonth;
    const key = keyOf(y, m);
    const entry = app.absCache[key];
    const seededNow = key === keyOf(now.getFullYear(), now.getMonth() + 1);
    if (!entry || (!entry.loading && (!entry.fetchedAt || Date.now() - U.parseDate(entry.fetchedAt)?.getTime() > 90000 && !seededNow))) {
      ensureAbsMonth(y, m);
    } else if (seededNow && entry.cached === false && !entry.loading && !entry.freshTried) {
      entry.freshTried = true;
      ensureAbsMonth(y, m, { force: true });
    }
    return;
  }
  if (app.route === 'calendar') {
    const now = new Date();
    if (app.ui.calYear == null || app.ui.calMonth == null) { app.ui.calYear = now.getFullYear(); app.ui.calMonth = now.getMonth() + 1; }
    ensureCalendarMonth(app.ui.calYear, app.ui.calMonth);
    return;
  }
  if (app.route === 'helpdesk') {
    const h = app.help;
    if ((h.items == null || (h.error && !h.items.length && !h.loading)) && !h.loading) loadHelpProblems();
    else if (h.tab === 'faq' && h.faq == null && !h.faqLoading) loadHelpFaq();
    return;
  }
  if (app.route === 'settings') {
    app.notifPermission = ('Notification' in window) ? Notification.permission : 'unsupported';
  }
}

// Auth actions
function startAuthPolling() {
  if (app._authTimer) clearInterval(app._authTimer);
  app._authTimer = setInterval(pollAuth, 1300);
  setTimeout(pollAuth, 350);
}

function stopAuthPolling() {
  if (app._authTimer) clearInterval(app._authTimer);
  app._authTimer = null;
}

async function pollAuth() {
  if (app._authPolling) return;
  app._authPolling = true;
  try {
    const res = await api.authStatus();
    const pend = res.auth && res.auth.pending;
    if (pend) {
      app.authPending = pend;
      if (pend.status === 'error') app.loginError = errText(pend.error_code || 'ms_error', pend.error);
      if (app.state) app.state.auth = res.auth;
      if (!pendingActive(pend)) stopAuthPolling();
      render();
      if (res.auth.authenticated && !pendingActive(pend)) {
        // Logged in: handle success below.
      } else {
        return;
      }
    }
    if (res.auth && res.auth.authenticated && !pendingActive(pend)) {
      stopAuthPolling();
      const wasPending = !!app.authPending || !(app.state && app.state.authenticated);
      app.authPending = null;
      app.loginError = null;
      app.ui.loginScreen = false;
      if (wasPending) {
        toast(t('toast.login_success'), 'success');
        await refreshState();
        render();
        maybeWatchExternalSync();
      }
    }
  } catch (e) { /* transient */ }
  finally { app._authPolling = false; }
}

async function startLogin(mode) {
  app.loginError = null;
  app.authPending = null;
  app.ui.loginScreen = true;
  app.ui.notifOpen = false; app.ui.moreOpen = false;
  render();
  try {
    const res = await api.login(mode || 'auto');
    app.authPending = res.pending || (res.auth && res.auth.pending) || null;
    if (app.state && res.auth) app.state.auth = res.auth;
    if (app.authPending && app.authPending.status === 'error') {
      app.loginError = errText(app.authPending.error_code || 'ms_error', app.authPending.error);
    }
    render();
    if (pendingActive(app.authPending)) startAuthPolling();
  } catch (e) {
    app.loginError = e && e.code && e.code !== 'network' ? errText(e.code, e.message) : (e && e.message) || t('err.network');
    if (e && e.code === 'network') app.loginError = t('err.network');
    app.authPending = null;
    render();
  }
}

async function cancelLogin() {
  stopAuthPolling();
  app.authPending = null;
  app.loginError = null;
  try { await api.cancelLogin(); } catch (e) { /* ignore */ }
  await refreshState({ silent: true });
  render();
}

// Sync
function maybeWatchExternalSync() {
  const s = app.state;
  if (!s || app.syncing) return;
  if (s.sync && s.sync.running) watchExternalSync({ announce: false });
}

async function refreshOpenThreadSilently(force = false) {
  const cid = app.ui.selectedConv;
  if (cid == null || app.route !== 'messages') return;
  if (!app.state || !app.state.authenticated) return;
  if (app.thread && app.thread.loading) return;
  if (app._threadRefreshing) return;
  if (!force && Date.now() < (app._nextThreadPollAt || 0)) return;
  app._threadRefreshing = true;
  let changed = false;
  try {
    const res = await api.thread(cid, 1);
    if (String(app.ui.selectedConv) !== String(cid) || app.route !== 'messages') return;
    const newMsgs = res.messages || [];
    const cur = app.thread && String(app.thread.id) === String(cid) ? app.thread : null;
    const curMsgs = (cur && cur.messages) || [];
    const fetchedAt = res.fetchedAt || res.fetched_at || new Date().toISOString();
    changed = !cur || JSON.stringify(curMsgs) !== JSON.stringify(newMsgs) || !!cur.error !== !!res.error;
    cacheThread(cid, newMsgs, fetchedAt);
    if (!changed) {
      // Keep metadata fresh even when nothing changed.
      cur.fetchedAt = fetchedAt;
      cur.cached = !!res.cached;
      cur.offline = !!res.offline;
      return;
    }
    app.thread = {
      id: String(cid), messages: newMsgs, loading: false,
      error: res.error || null, errorCode: res.error ? (res.offline ? 'offline' : 'error') : null,
      fetchedAt, cached: !!res.cached, offline: !!res.offline
    };
    // Update the conversation preview when a newer message arrives.
    const convs = (app.state.data && app.state.data.messages && app.state.data.messages.conversations) || [];
    const conv = convs.find((c) => String(c.conversationId) === String(cid));
    const lastMsg = newMsgs.length ? newMsgs[newMsgs.length - 1] : null;
    if (conv && lastMsg && (!conv.lastMessage || String(conv.lastMessage.sentAt) !== String(lastMsg.sentAt) || conv.lastMessage.content !== lastMsg.content)) {
      conv.lastMessage = { content: lastMsg.content || '', sentAt: lastMsg.sentAt, senderId: lastMsg.senderId, messageType: lastMsg.messageType || 1 };
    }
    markConversationReadLocal(cid);
    api.markThreadSeen(cid).catch(() => {});
    render();
  } catch (e) { /* keep existing thread */ }
  finally {
    app._threadRefreshing = false;
    // Poll faster after changes and slower while idle.
    let delay = changed ? 10000 : Math.min(60000, Math.max(10000, app._threadPollDelay + 10000));
    if (app.realtime && app.realtime.connected) delay = Math.max(delay, 45000);
    app._threadPollDelay = delay;
    app._nextThreadPollAt = Date.now() + delay;
  }
}

function autoRefreshOpenThread() {
  if (app.route !== 'messages' || app.ui.selectedConv == null) return;
  if (document.visibilityState !== 'visible' || document.hidden) return;
  if (!app.state || !app.state.authenticated) return;
  if (app.sendingMessage || app.switchingYear || app.modal) return;
  if (navigator.connection && navigator.connection.saveData) return;
  if (Date.now() < (app._nextThreadPollAt || 0)) return;
  refreshOpenThreadSilently();
}

async function watchExternalSync({ announce = true } = {}) {
  if (app._externalWatch) return;
  app._externalWatch = true;
  app.syncing = true;
  render();
  let last = null;
  const deadline = Date.now() + 150000;
  let first = true;
  while (Date.now() < deadline) {
    if (!first) await sleep(450);
    first = false;
    try { last = await api.syncStatus(); } catch (e) { break; }
    app.syncJob = last.sync || null;
    if (app.route === 'settings') render();
    if (!last.sync || !last.sync.running) break;
  }
  app.syncing = false;
  app._externalWatch = false;
  await refreshState();
  const finished = (app.state && app.state.lastSync) || (last && last.lastSync) || null;
  if (finished) {
    announceSyncResult(finished, announce);
    desktopNotifyChanges(finished);
  }
  refreshOpenThreadSilently();
}

function announceSyncResult(last, announce = true) {
  if (!last) return;
  const status = last.status;
  const changes = last.summary ? last.summary.changes_count || 0 : 0;
  const failed = last.summary ? last.summary.failedCount || 0 : 0;
  const trigger = last.trigger || '';
  if (status === 'ok') {
    if (trigger === 'year_switch' && !changes) return;
    if (!announce && !changes) return;
    if (changes > 0) toast(t('toast.synced_changes', { n: changes }), 'success');
    else toast(t('toast.synced'), 'success');
  } else if (status === 'partial') {
    if (!announce) return;
    toast(t('toast.partial', { n: failed }), 'warn');
  } else if (status === 'offline') {
    if (!announce) return;
    const relay = !!(last.summary && last.summary.relay_unreachable);
    quietToast(relay ? 'sync-relay' : 'sync-offline', t(relay ? 'banner.offline_relay' : 'toast.offline'), 'warn', 120000);
  } else if (status === 'auth_expired') {
    toast(t('toast.auth_expired'), 'error');
  } else if (status === 'error') {
    if (!announce) return;
    toast(t('toast.sync_error', { error: (last.summary && last.summary.message) || '' }), 'error');
  }
}

function desktopNotifyChanges(last) {
  if (!last || !last.summary || !Array.isArray(last.summary.changes)) return;
  if (app.local.notify !== true) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  for (const ch of last.summary.changes.slice(0, 3)) {
    const info = changeInfo(ch);
    try {
      new Notification('Kompas', {
        body: `${info.title}${info.detail ? ' — ' + info.detail : ''}`,
        icon: U.appUrl('/favicon.svg'),
        tag: `kompas-${ch.kind}-${Date.now()}`
      });
    } catch (e) { /* ignore */ }
  }
}

async function triggerSync() {
  if (app.syncing) return;
  if (!app.state || !app.state.authenticated) { app.ui.loginScreen = true; render(); return; }
  try {
    await api.startSync(false);
  } catch (e) {
    if (e.status === 401) { app.ui.loginScreen = true; render(); return; }
    handleError(e);
    return;
  }
  await watchExternalSync({ announce: true });
}

async function autoSyncTick() {
  const s = app.state;
  if (!s || app.syncing || app.snapshotOnly) return;
  if (!s.authenticated || !s.hasData || (s.auth && s.auth.expired)) return;
  if (app.local.autoSync === false) return;
  if (app.authPending) return;
  if (document.visibilityState !== 'visible') return;
  if (navigator.connection && navigator.connection.saveData) return;
  if (s.sync && s.sync.running) { maybeWatchExternalSync(); return; }
  const intervalMs = Math.max(1, syncIntervalMinutes()) * 60000;
  const last = s.lastSync;
  const lastAt = last && last.finished_at ? new Date(last.finished_at).getTime() : 0;
  if (lastAt && Date.now() - lastAt < intervalMs) return;
  if (last && (last.status === 'offline' || last.status === 'error') && Date.now() - lastAt < 120000) return;
  try {
    const res = await api.startSync(true);
    if (res && res.started) await watchExternalSync({ announce: false });
    else if (res && res.sync && res.sync.running) maybeWatchExternalSync();
  } catch (e) { /* ignore auto sync errors */ }
}

// Messages
function markConversationReadLocal(cid) {
  const msgs = app.state.data && app.state.data.messages;
  if (!msgs) return;
  const conv = (msgs.conversations || []).find((c) => String(c.conversationId) === String(cid));
  const unreadEntry = (msgs.unread || []).find((u) => String(u.conversationId) === String(cid));
  if (conv && conv.unread) {
    conv.unread = false;
    const n = unreadEntry ? Number(unreadEntry.count || 1) : 1;
    msgs.unreadTotal = Math.max(0, (msgs.unreadTotal || 0) - n);
  }
  if (Array.isArray(msgs.unread)) {
    msgs.unread = msgs.unread.filter((u) => String(u.conversationId) !== String(cid));
  }
}

async function openConversation(id, { push = true, force = false } = {}) {
  const cid = String(id);
  const same = app.ui.selectedConv === cid && app.thread && app.thread.id === cid;
  if (same && !force && !app.thread.loading && app.thread.messages.length) {
    if (app.route !== 'messages') navigate('messages', { id: cid });
    return;
  }
  app.ui.selectedConv = cid;
  if (app.route === 'messages' && location.hash !== `#/messages/${encodeURIComponent(cid)}`) {
    history.replaceState(null, '', `#/messages/${encodeURIComponent(cid)}`);
  }
  const keep = same && !force ? (app.thread.messages || []) : [];
  app.thread = { id: cid, messages: keep, loading: true, error: null, errorCode: null, fetchedAt: app.thread?.id === cid ? app.thread.fetchedAt : null, cached: app.thread?.id === cid ? app.thread.cached : false, offline: false };
  app._lastThreadScrollKey = null;
  app._threadPollDelay = 10000;
  app._nextThreadPollAt = 0;
  render();
  try {
    const res = await api.thread(cid, 1);
    if (String(app.ui.selectedConv) !== cid) return;
    const fetchedAt = res.fetchedAt || res.fetched_at || new Date().toISOString();
    const msgs = res.messages || [];
    app.thread = {
      id: cid, messages: msgs, loading: false,
      error: res.error || null,
      errorCode: res.error ? (res.offline ? 'offline' : 'error') : null,
      fetchedAt,
      cached: !!res.cached, offline: !!res.offline
    };
    cacheThread(cid, msgs, fetchedAt);
    app._threadPollDelay = 10000;
    app._nextThreadPollAt = Date.now() + 10000;
    api.realtimeJoin({ conversationId: cid }).catch(() => {});
    markConversationReadLocal(cid);
    render();
    api.markThreadSeen(cid).then(() => refreshState({ silent: true })).catch(() => {});
  } catch (e) {
    if (String(app.ui.selectedConv) !== cid) return;
    const local = threadCache[cid];
    if (local && Array.isArray(local.messages)) {
      app.thread = {
        id: cid, messages: local.messages, loading: false, error: null, errorCode: null,
        fetchedAt: local.fetchedAt || null, cached: true, offline: true
      };
      app._threadPollDelay = 30000;
      app._nextThreadPollAt = Date.now() + 30000;
      markConversationReadLocal(cid);
      render();
      return;
    }
    app.thread = { id: cid, messages: [], loading: false, error: e.message || t('messages.error_load'), errorCode: e.code || 'error', fetchedAt: null, cached: false, offline: e.code === 'offline' || e.network };
    render();
  }
}

function saveOutbox() {
  try { localStorage.setItem(LS_OUTBOX, JSON.stringify(app.outbox || [])); } catch (e) { /* ignore */ }
}

function outboxFor(convId) {
  return (app.outbox || []).filter((o) => String(o.convId) === String(convId));
}

function applySentMessage(convId, content, res) {
  const cid = String(convId);
  if (app.route === 'messages' && String(app.ui.selectedConv) === cid) {
    app.thread = {
      id: cid,
      messages: (res && res.messages) || (app.thread && String(app.thread.id) === cid ? app.thread.messages : []),
      loading: false,
      error: null, errorCode: null,
      fetchedAt: (res && (res.fetchedAt || res.fetched_at)) || new Date().toISOString(),
      cached: !!(res && res.cached), offline: false
    };
    app._lastThreadScrollKey = null;
    cacheThread(cid, app.thread.messages, app.thread.fetchedAt);
  }
  const convs = (app.state && app.state.data && app.state.data.messages && app.state.data.messages.conversations) || [];
  const me = (app.state && app.state.data && app.state.data.profile && app.state.data.profile.id) || (app.state && app.state.claims && app.state.claims.nameid) || '';
  const conv = convs.find((c) => String(c.conversationId) === cid);
  if (conv) {
    conv.lastMessage = { content, sentAt: (res && res.sentAt) || new Date().toISOString(), senderId: me, messageType: 1 };
    conv.unread = false;
  }
}

function queueOutboxMessage(convId, content) {
  const item = { id: U.uid('ob'), convId: String(convId), content, ts: new Date().toISOString() };
  app.outbox.push(item);
  saveOutbox();
  return item;
}

async function sendCurrentMessage(convId) {
  if (app.sendingMessage) return;
  const ta = document.getElementById('composer-input');
  const content = String((ta && ta.value) || (app.ui.drafts && app.ui.drafts[convId]) || '').trim();
  if (!content) return;
  if (content.length > 4000) { toast(t('toast.msg_too_long'), 'warn'); return; }
  app.sendingMessage = true;
  render();
  try {
    const sendId = /^\d+$/.test(String(convId)) ? Number(convId) : convId;
    const res = await api.sendMessage(sendId, content);
    app.ui.drafts[convId] = '';
    applySentMessage(convId, content, res);
    app.sendingMessage = false;
    render();
  } catch (e) {
    app.sendingMessage = false;
    if (e.code === 'offline' || e.network || navigator.onLine === false) {
      // Keep messages in the local outbox while offline.
      app.ui.drafts[convId] = '';
      queueOutboxMessage(convId, content);
      toast(t('messages.queued_offline'), 'warn');
    } else if (e.code !== 'empty_message') {
      handleError(e);
    }
    render();
  }
}

// Send queued messages oldest first once online.
async function flushOutbox() {
  if (app._flushingOutbox) return;
  if (!app.outbox || !app.outbox.length) return;
  if (navigator.onLine === false) return;
  if (!app.state || !app.state.authenticated) return;
  if (app.switchingYear) return;
  app._flushingOutbox = true;
  let sent = 0;
  let failed = 0;
  try {
    while (app.outbox.length && navigator.onLine !== false) {
      const item = app.outbox[0];
      app.sendingOutboxId = item.id;
      if (app.route === 'messages') render();
      try {
        const sendId = /^\d+$/.test(String(item.convId)) ? Number(item.convId) : item.convId;
        const res = await api.sendMessage(sendId, item.content);
        app.outbox.shift();
        saveOutbox();
        sent += 1;
        applySentMessage(item.convId, item.content, res || {});
      } catch (e) {
        if (e.code === 'offline' || e.network || navigator.onLine === false || e.status === 401) break; // keep for later
        app.outbox.shift();
        saveOutbox();
        if (e.code !== 'empty_message') failed += 1;
      }
    }
  } finally {
    app.sendingOutboxId = null;
    app._flushingOutbox = false;
    if (sent > 0) toast(t('toast.outbox_sent', { n: sent }), 'success');
    if (failed > 0) toast(t('toast.outbox_failed'), 'error');
    if ((sent > 0 || failed > 0) && app.route === 'messages') render();
  }
}

// Help desk
async function loadHelpProblems({ silent = false } = {}) {
  const h = app.help;
  if (h.loading) return;
  h.loading = true;
  h.error = null;
  if (!silent) render();
  try {
    const res = await api.helpProblems(0, 0, 1);
    h.items = res.items || [];
    h.fetchedAt = res.fetched_at || res.fetchedAt || null;
    h.cached = !!res.cached;
    h.offline = !!res.offline;
    h.error = res.error || null;
  } catch (e) {
    h.error = e.message || t('helpdesk.error');
    h.offline = e.code === 'offline' || !!e.network;
    if (h.items == null) h.items = [];
  }
  h.loading = false;
  if (app.route === 'helpdesk') render();
}

async function loadHelpFaq({ silent = false } = {}) {
  const h = app.help;
  if (h.faqLoading) return;
  h.faqLoading = true;
  h.faqError = null;
  if (!silent) render();
  try {
    const res = await api.helpFaq(1);
    h.faq = res.items || [];
    h.faqFetchedAt = res.fetched_at || res.fetchedAt || null;
    h.faqCached = !!res.cached;
    h.faqOffline = !!res.offline;
    h.faqError = res.error || null;
  } catch (e) {
    h.faqError = e.message || t('helpdesk.error');
    h.faqOffline = e.code === 'offline' || !!e.network;
    if (h.faq == null) h.faq = [];
  }
  h.faqLoading = false;
  if (app.route === 'helpdesk') render();
}

async function openHelpProblem(id) {
  const h = app.help;
  const pid = String(id);
  h.selectedId = pid;
  h.formOpen = false;
  h.problem = null;
  h.problemError = null;
  h.messages = [];
  h.messagesError = null;
  h.replyDraft = '';
  h.replyError = null;
  h.replying = false;
  h.problemLoading = true;
  h.messagesLoading = true;
  api.realtimeJoin({ problemId: pid }).catch(() => {});
  render({ resetScroll: true });
  const [pRes, mRes] = await Promise.allSettled([api.helpProblem(pid, 1), api.helpProblemMessages(pid, 0, 50, 1)]);
  if (String(app.help.selectedId) !== pid) return;
  let offlineFlag = false;
  if (pRes.status === 'fulfilled') {
    h.problem = pRes.value.problem || null;
    h.problemError = pRes.value.error || null;
    offlineFlag = offlineFlag || !!pRes.value.offline;
  } else {
    h.problemError = (pRes.reason && pRes.reason.message) || t('helpdesk.error');
    offlineFlag = offlineFlag || !!(pRes.reason && (pRes.reason.network || pRes.reason.code === 'offline'));
  }
  h.problemLoading = false;
  if (mRes.status === 'fulfilled') {
    h.messages = mRes.value.messages || [];
    h.messagesError = mRes.value.error || null;
    offlineFlag = offlineFlag || !!mRes.value.offline;
  } else {
    h.messagesError = (mRes.reason && mRes.reason.message) || t('helpdesk.error');
    offlineFlag = offlineFlag || !!(mRes.reason && (mRes.reason.network || mRes.reason.code === 'offline'));
  }
  h.messagesLoading = false;
  h.offline = offlineFlag;
  if (app.route === 'helpdesk') render();
}

async function submitHelpProblem() {
  const h = app.help;
  if (h.submitting) return;
  const title = String(h.formTitle || '').trim();
  const context = String(h.formContext || '').trim();
  if (!title || !context) {
    h.formError = t('helpdesk.required');
    render();
    return;
  }
  h.submitting = true;
  h.formError = null;
  render();
  try {
    const attachments = (h.formFiles || []).map((f) => ({ contentType: f.contentType, attachmentBase64: f.base64, name: f.name }));
    const res = await api.createHelpProblem({ type: Number(h.formType) || 1, title, context, attachments });
    h.submitting = false;
    h.formOpen = false;
    h.formTitle = '';
    h.formContext = '';
    h.formType = 1;
    h.formFiles = [];
    toast(t('helpdesk.created'), 'success');
    await loadHelpProblems({ silent: true });
    if (res && res.id != null) openHelpProblem(res.id);
    else if (app.route === 'helpdesk') render();
  } catch (e) {
    h.submitting = false;
    if (e.code === 'offline' || e.network) h.formError = t('err.network');
    else h.formError = e.message || t('helpdesk.error');
    if (app.route === 'helpdesk') render();
  }
}

async function submitHelpReply(problemId) {
  const h = app.help;
  if (h.replying || h.selectedId == null) return;
  const content = String(h.replyDraft || '').trim();
  if (!content) {
    h.replyError = t('helpdesk.reply_empty');
    render();
    return;
  }
  if (content.length > 4000) {
    h.replyError = t('toast.msg_too_long');
    render();
    return;
  }
  h.replying = true;
  h.replyError = null;
  render();
  try {
    await api.replyHelpProblem(problemId, content);
    h.replying = false;
    h.replyDraft = '';
    try {
      const res = await api.helpProblemMessages(problemId, 0, 50, 1);
      if (String(app.help.selectedId) === String(problemId)) {
        h.messages = res.messages || [];
        h.messagesLoading = false;
        h.messagesError = res.error || null;
      }
    } catch (e) { /* keep existing messages; reply was sent */ }
    if (app.route === 'helpdesk') render();
  } catch (e) {
    h.replying = false;
    if (e && (e.network || e.code === 'offline')) h.replyError = t('err.network');
    else h.replyError = (e && e.message) || t('helpdesk.reply_error');
    if (app.route === 'helpdesk') render();
  }
}

function readFileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      resolve(s.includes(',') ? s.split(',', 2)[1] : s);
    };
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

async function handleHelpFiles(input) {
  const h = app.help;
  const files = Array.from((input && input.files) || []);
  if (input) input.value = '';
  const allowed = { pdf: 1, doc: 2, docx: 3, png: 4, jpg: 5, jpeg: 6, xls: 7, xlsx: 8 };
  h.formFiles = h.formFiles || [];
  for (const f of files) {
    if (h.formFiles.length >= 4) { h.formError = t('helpdesk.files_too_many'); break; }
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    const contentType = allowed[ext];
    if (!contentType) { h.formError = t('helpdesk.files_bad_type'); continue; }
    if (f.size > 5 * 1024 * 1024) { h.formError = t('helpdesk.files_too_big'); continue; }
    try {
      const base64 = await readFileBase64(f);
      h.formFiles.push({ name: f.name.slice(0, 120), contentType, base64, size: f.size });
      h.formError = null;
    } catch (e) { h.formError = t('helpdesk.files_bad_type'); }
  }
  if (app.route === 'helpdesk') render();
}

function downloadFile(name, content, mime = 'application/octet-stream') {
  try {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch (e) { return false; }
}

function exportGradesCsv() {
  const g = (app.state && app.state.data && app.state.data.grades) || {};
  const sr = getLang() === 'sr';
  const q = (v) => `"${String(v == null ? '' : v).replaceAll('"', '""')}"`;
  const rows = [sr
    ? ['Predmet', 'Prosjek', 'Zakljucna', 'Semestar', 'Ocjena', 'Vrijednost', 'Datum']
    : ['Subject', 'Average', 'Final', 'Semester', 'Grade', 'Value', 'Date']];
  for (const c of g.courses || []) {
    const final = c.finalGrade != null ? c.finalGrade : c.roundedGrade;
    for (const gr of c.grades || []) {
      rows.push([c.name || '', U.fmtNum(c.average, 2), final == null ? '' : final, gr.semester || '', gr.label || '', gr.value == null ? '' : gr.value, gr.date || '']);
    }
    if (!(c.grades || []).length) rows.push([c.name || '', U.fmtNum(c.average, 2), final == null ? '' : final, '', '', '', '']);
  }
  const csv = '\uFEFF' + rows.map((r) => r.map(q).join(';')).join('\r\n') + '\r\n';
  const ok = downloadFile(`kompas-ocjene-${U.localDateStr(new Date())}.csv`, csv, 'text/csv;charset=utf-8');
  if (ok) toast(t('toast.grades_exported'), 'success', 2600);
}

function exportGradesJson() {
  const g = (app.state && app.state.data && app.state.data.grades) || {};
  const payload = {
    generatedAt: new Date().toISOString(),
    currentYear: app.state.currentYear || null,
    summary: {
      overallAverage: g.overallAverage, overallRounded: g.overallRounded,
      roundedSum: g.roundedSum, roundedCount: g.roundedCount,
      courseCount: g.courseCount, totalGrades: g.totalGrades, distribution: g.distribution
    },
    courses: g.courses || []
  };
  const ok = downloadFile(`kompas-ocjene-${U.localDateStr(new Date())}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  if (ok) toast(t('toast.grades_exported'), 'success', 2600);
}

function resetHelp() {
  app.help = freshHelp();
}

// Schedule and data
async function loadScheduleWeek(start, { force = true, silent = false } = {}) {
  const existing = app.weekCache[start];
  if (existing && existing.loading) return;
  if (existing && !force) return;
  app.weekCache[start] = { ...(existing || {}), loading: true, error: null };
  if (app.route === 'schedule') render();
  try {
    const res = await api.scheduleWeek(start, 1);
    app.weekCache[start] = {
      week: res.week, fetchedAt: res.fetched_at || null, cached: !!res.cached,
      offline: !!res.offline, error: res.error || null, loading: false
    };
    if (start === currentMonday() && res.week && app.state) app.state.data.schedule = res.week;
  } catch (e) {
    app.weekCache[start] = { ...(app.weekCache[start] || { week: null }), loading: false, error: e.message || t('err.network') };
  }
  if (app.route === 'schedule') render();
}

async function ensureAbsMonth(y, m, { force = false } = {}) {
  const key = keyOf(y, m);
  const existing = app.absCache[key];
  if (existing && existing.loading) return;
  if (existing && !force && existing.fetchedAt && Date.now() - (U.parseDate(existing.fetchedAt)?.getTime() || 0) < 90000) return;
  app.absCache[key] = { ...(existing || { items: [] }), loading: true, error: null };
  if (app.route === 'absences') render();
  try {
    const res = await api.absenceMonth(y, m, 1);
    app.absCache[key] = {
      items: res.items || [], fetchedAt: res.fetched_at || null, cached: !!res.cached,
      offline: !!res.offline, error: res.error || null, loading: false
    };
  } catch (e) {
    app.absCache[key] = { ...(app.absCache[key] || { items: [] }), loading: false, error: e.message || t('err.network') };
  }
  if (app.route === 'absences') render();
}

async function ensureCalendarMonth(y, m, { force = false } = {}) {
  const key = keyOf(y, m);
  if (app.calLoading === key) return;
  const lastLoaded = app.calLoaded[key];
  if (lastLoaded && !force && Date.now() - lastLoaded < 60000) return;
  app.calLoading = key;
  if (app.route === 'calendar') render();
  try {
    const first = `${key}-01`;
    const lastDay = new Date(y, m, 0).getDate();
    const last = `${key}-${String(lastDay).padStart(2, '0')}`;
    const res = await api.eventsRange(first, last);
    if (res && Array.isArray(res.events) && app.state) app.state.data.events = res.events;
    app.calLoaded[key] = Date.now();
  } catch (e) { app.calLoaded[key] = Date.now(); }
  app.calLoading = null;
  if (app.route === 'calendar') render();
}

async function loadMoreAnnouncements() {
  if (app.ui.annLoading) return;
  const tab = app.ui.annTab === 'archive' ? 'archive' : 'active';
  const archive = tab === 'archive';
  const box = (app.state.data.announcements && app.state.data.announcements[tab]) || { items: [] };
  const skip = (box.items || []).length;
  app.ui.annLoading = true;
  render();
  try {
    const res = await api.announcementsMore(archive, skip);
    if (app.state.data.announcements) app.state.data.announcements[tab] = res.announcements;
  } catch (e) {
    handleError(e, 'announcements.more_error');
  }
  app.ui.annLoading = false;
  render();
}

// Notifications
async function markNotificationSeen(id) {
  const data = app.state.data;
  const items = (data.notifications && data.notifications.items) || [];
  const item = items.find((x) => String(x.id) === String(id));
  if (!item) return;
  if (item.isSeen) return;
  item.isSeen = true;
  data.notifications.count = Math.max(0, (data.notifications.count || 0) - 1);
  render();
  try {
    await api.seenNotification(item.id);
    refreshState({ silent: true });
  } catch (e) {
    handleError(e);
    refreshState({ silent: true });
  }
}

async function dismissChanges() {
  try {
    await api.markChangesSeen();
    if (app.state && app.state.changes) {
      app.state.changes.unseen = [];
      app.state.changes.unseenCount = 0;
      for (const c of app.state.changes.items || []) c.seen = true;
    }
    render();
  } catch (e) { handleError(e); }
}

// Account
function openModal(modal) { app.modal = modal; render(); }
function openClassicEdukom() {
  if (typeof window !== 'undefined' && window.KOMPAS_EXT && window.parent !== window) {
    try { window.parent.postMessage({ source: 'kompas-ext-app', type: 'classic' }, 'https://ucenik.edukom.org'); } catch (e) { /* ignore */ }
  } else {
    try { window.open('https://ucenik.edukom.org/', '_blank', 'noopener'); } catch (e) { /* ignore */ }
  }
}
function closeModal() { app.modal = null; render(); }

async function doLogout(clearCache) {
  app.modal = null;
  closeRealtime();
  try { await api.logout(!!clearCache); } catch (e) { /* ignore */ }
  app.authPending = null; app.loginError = null; app.thread = { id: null, messages: [], loading: false, error: null, errorCode: null, fetchedAt: null, cached: false, offline: false };
  app.ui.selectedConv = null; app.ui.loginScreen = false; app.ui.notifOpen = false; app.ui.moreOpen = false;
  app.compare = { loading: false, data: null, error: null };
  resetHelp();
  if (clearCache) {
    app.weekCache = {}; app.absCache = {}; app.calLoaded = {}; app.calLoading = null; app._lastThreadScrollKey = null;
    for (const k of Object.keys(threadCache)) delete threadCache[k];
    try { localStorage.removeItem(LS_THREADS); } catch (e) { /* ignore */ }
  }
  const s = await api.state().catch(() => null);
  if (s) { applyState(s); } else if (app.state) { app.state.authenticated = false; app.state.auth.authenticated = false; }
  render({ resetScroll: true });
  if (clearCache) toast(t('settings.clear_done'), 'success');
}

async function doClearCache() {
  app.modal = null;
  try {
    await api.clearCache();
    app.weekCache = {}; app.absCache = {}; app.calLoaded = {}; app.calLoading = null; app.thread = { id: null, messages: [], loading: false, error: null, errorCode: null, fetchedAt: null, cached: false, offline: false };
    app.ui.selectedConv = null; app._lastThreadScrollKey = null;
    resetHelp();
    await refreshState();
    toast(t('settings.clear_done'), 'success');
  } catch (e) { handleError(e); render(); }
}

async function handleImportFile(file) {
  if (!file) return;
  app.settingsError = null;
  let parsed;
  try { parsed = JSON.parse(await file.text()); }
  catch (e) { app.settingsError = t('settings.import_error'); render(); return; }
  try {
    await api.importCache(parsed);
    app.weekCache = {}; app.absCache = {}; app.calLoaded = {}; app.calLoading = null; app._lastThreadScrollKey = null;
    resetHelp();
    await refreshState();
    toast(t('toast.imported'), 'success');
  } catch (e) {
    app.settingsError = e && e.code === 'bad_import' ? t('settings.import_error') : t('toast.import_failed', { error: (e && e.message) || '' });
    render();
  }
}

function setSetting(key, value) {
  if (key === 'theme') {
    app.local.theme = value;
    saveLocal(); applyTheme(); render(); return;
  }
  if (key === 'lang') {
    app.local.lang = value === 'en' ? 'en' : 'sr';
    setLang(app.local.lang);
    if (app.local.lang === 'sr' && app.local.script !== 'cyrillic') app.local.script = 'latin';
    saveLocal(); render(); return;
  }
  if (key === 'script') {
    app.local.script = value === 'cyrillic' ? 'cyrillic' : 'latin';
    saveLocal(); render(); return;
  }
  if (key === 'textSize') {
    app.local.textSize = value === 'small' || value === 'large' ? value : 'normal';
    saveLocal(); applyTextSize(); render(); return;
  }
  if (key === 'syncInterval') {
    const n = Number(value);
    app.local.syncInterval = n > 0 ? n : null;
    saveLocal(); render(); return;
  }
}

async function enableNotifications() {
  if (!('Notification' in window)) return;
  try {
    const perm = await Notification.requestPermission();
    app.notifPermission = perm;
    if (perm === 'granted') {
      app.local.notify = true;
      saveLocal();
      toast(t('toast.notif_perm'), 'success');
    }
  } catch (e) { /* ignore */ }
  render();
}

async function switchYear(yearId) {
  const s = app.state;
  if (!s || !s.authenticated) { toast(t('err.not_connected'), 'warn'); return; }
  if (String(yearId) === String(s.currentYear && s.currentYear.id)) { app.ui.yearOpen = false; render(); return; }
  if (app.switchingYear) return;
  app.ui.yearOpen = false;
  app.switchingYear = true;
  render();
  try {
    const res = await api.switchYear(yearId);
    // Drop in-memory caches for the old school year.
    app.weekCache = {};
    app.absCache = {};
    app.calLoaded = {};
    app.calLoading = null;
    app.thread = { id: null, messages: [], loading: false, error: null, errorCode: null, fetchedAt: null, cached: false, offline: false };
    app.ui.selectedConv = null;
    app.ui.absSelectedDay = null;
    app.ui.calSelectedDay = null;
    app.ui.convSearch = '';
    app.ui.weekStart = U.localDateStr(U.mondayOf(new Date()));
    app.ui.annOpen = null;
    app._lastThreadScrollKey = null;
    app.compare = { loading: false, data: null, error: null };
    if (app.route === 'messages') history.replaceState(null, '', '#/messages');
    app.switchingYear = false;
    await refreshState();
    maybeWatchExternalSync();
    const nm = (res && res.name) || (app.state && app.state.currentYear && app.state.currentYear.name) || '';
    toast(t('toast.year_switched', { year: nm }), 'success');
    render();
  } catch (e) {
    app.switchingYear = false;
    if (e.code === 'offline' || e.network) toast(t('err.year_switch_offline'), 'warn');
    else if (e.code === 'sync_running') toast(t('err.year_switch_busy'), 'warn');
    else {
      const key = e.code ? `err.${e.code}` : '';
      const known = key && t(key) !== key;
      toast(known ? t(key) : (e.message || t('err.year_switch_failed')), 'error');
    }
    render();
  }
}

// Schedule export
function icsEscape(s) {
  return String(s || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function icsDate(d) {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function icsFold(line) {
  // Fold long iCalendar lines per RFC 5545.
  const out = [];
  let cur = '';
  for (const ch of String(line)) {
    if (cur.length >= 72) { out.push(cur); cur = ' '; }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}

function buildScheduleIcs(items) {
  const now = icsDate(new Date());
  const calName = getLang() === 'sr' ? 'Kompas raspored' : 'Kompas schedule';
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kompas//Edukom student client//EN',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsEscape(calName)}`
  ];
  let count = 0;
  for (const it of items) {
    if (!it || it.status === 'not_held') continue;
    const start = U.parseDate(it.start);
    if (!start) continue;
    let end = U.parseDate(it.end);
    if (!end || end.getTime() <= start.getTime()) end = new Date(start.getTime() + 45 * 60000);
    const room = it.room ? String(it.room).trim() : '';
    const group = it.group ? String(it.group).trim() : '';
    const desc = [it.teacher, group && group !== room ? group : ''].filter(Boolean).join(' · ');
    lines.push(
      'BEGIN:VEVENT',
      `UID:kompas-${U.localDateStr(start)}-${start.getTime()}-${count}@kompas.local`,
      `DTSTAMP:${now}`,
      `DTSTART:${icsDate(start)}`,
      `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsEscape(it.course || '')}`
    );
    if (room) lines.push(`LOCATION:${icsEscape(room)}`);
    if (desc) lines.push(`DESCRIPTION:${icsEscape(desc)}`);
    lines.push('END:VEVENT');
    count += 1;
  }
  lines.push('END:VCALENDAR');
  return { text: lines.map(icsFold).join('\r\n') + '\r\n', count };
}

function exportScheduleIcs() {
  const ws = app.ui.weekStart || currentMonday();
  const entry = (app.weekCache || {})[ws];
  const items = (entry && entry.week && entry.week.items) || [];
  const { text, count } = buildScheduleIcs(items);
  if (!count) { toast(t('schedule.export_empty'), 'warn'); return; }
  try {
    const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kompas-raspored-${ws}.ics`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(t('schedule.exported'), 'success');
  } catch (e) {
    toast(t('common.error'), 'error');
  }
}

// Action handlers
function handleAction(action, el) {
  switch (action) {
    case 'sync': triggerSync(); break;
    case 'theme-toggle': toggleTheme(); break;
    case 'install-app': installApp(); break;
    case 'reload-app': location.reload(); break;
    case 'open-classic-edukom': openClassicEdukom(); break;
    case 'login-lang': setSetting('lang', el.dataset.lang === 'sr' ? 'sr' : 'en'); break;
    case 'toggle-years':
      app.ui.yearOpen = !app.ui.yearOpen; app.ui.notifOpen = false; app.ui.moreOpen = false; render();
      break;
    case 'switch-year': switchYear(el.dataset.year); break;
    case 'open-login': app.ui.loginScreen = true; app.loginError = null; render(); break;
    case 'continue-cached': app.ui.loginScreen = false; app.loginError = null; stopAuthPolling(); cancelLogin(); break;
    case 'login-device': startLogin('device'); break;
    case 'login-browser': startLogin('browser'); break;
    case 'cancel-login': cancelLogin(); break;
    case 'copy-code': {
      const code = el.dataset.code || (app.authPending && app.authPending.user_code) || '';
      if (navigator.clipboard && code) navigator.clipboard.writeText(code).then(() => toast(t('login.pending.copied'), 'success')).catch(() => toast(t('toast.copy_failed'), 'warn'));
      break;
    }
    case 'dismiss-changes': dismissChanges(); break;
    case 'toggle-notifs': app.ui.notifOpen = !app.ui.notifOpen; app.ui.moreOpen = false; app.ui.yearOpen = false; render(); break;
    case 'toggle-more': app.ui.moreOpen = !app.ui.moreOpen; app.ui.notifOpen = false; app.ui.yearOpen = false; render(); break;
    case 'close-popovers':
      if (app.ui.notifOpen || app.ui.moreOpen || app.ui.yearOpen) { app.ui.notifOpen = false; app.ui.moreOpen = false; app.ui.yearOpen = false; render(); }
      break;
    case 'notif-seen': markNotificationSeen(el.dataset.id); break;
    case 'reconnect': app.ui.loginScreen = true; startLogin(app.state.config.effective_login_mode || 'device'); break;
    case 'ask-logout': openModal({
      action: 'logout', icon: 'logout', danger: false,
      title: t('settings.logout_title'), text: t('settings.logout_text'), confirmLabel: t('settings.logout_confirm'),
      secondary: { label: t('settings.logout_clear'), mode: 'clear' }
    }); break;
    case 'modal-secondary': {
      const m = app.modal;
      if (m && m.action === 'logout') {
        app.modal = { ...m, danger: true, title: t('settings.logout_clear_title'), text: t('settings.logout_clear_text'), confirmLabel: t('settings.logout_clear'), clear: true, secondary: null };
        render();
      }
      break;
    }
    case 'ask-clear': openModal({ action: 'clear-cache', icon: 'trash', danger: true, title: t('settings.clear_title'), text: t('settings.clear_text'), confirmLabel: t('settings.clear') }); break;
    case 'close-modal': closeModal(); break;
    case 'confirm-modal': {
      const m = app.modal;
      if (!m) break;
      if (m.action === 'logout') doLogout(!!m.clear);
      else if (m.action === 'clear-cache') doClearCache();
      else closeModal();
      break;
    }
    case 'toggle-auto-sync':
      app.local.autoSync = app.local.autoSync === false;
      saveLocal();
      toast(app.local.autoSync ? t('toast.auto_sync_on') : t('toast.auto_sync_off'), 'info', 2400);
      render();
      break;
    case 'toggle-notify':
      app.local.notify = !app.local.notify; saveLocal(); render();
      break;
    case 'enable-notify': enableNotifications(); break;
    case 'set-setting': setSetting(el.dataset.key, el.dataset.value); break;
    case 'pick-import': { const f = document.getElementById('import-file'); if (f) f.click(); break; }
    case 'open-conv': navigate('messages', { id: el.dataset.id }); break;
    case 'open-announcement': app.ui.annTab = 'active'; app.ui.annOpen = el.dataset.id; navigate('announcements'); break;
    case 'select-conv': openConversation(el.dataset.id); break;
    case 'close-thread':
      app.ui.selectedConv = null; app.thread = { id: null, messages: [], loading: false, error: null, errorCode: null, fetchedAt: null, cached: false, offline: false };
      history.replaceState(null, '', '#/messages'); render();
      break;
    case 'refresh-thread': if (app.ui.selectedConv != null) openConversation(app.ui.selectedConv, { force: true }); break;
    case 'schedule-day': app.ui.scheduleDay = el.dataset.date || null; render(); break;
    case 'schedule-nav': {
      const start = el.dataset.start;
      app.ui.weekStart = start;
      app.ui.scheduleDay = null;
      loadScheduleWeek(start, { force: true });
      break;
    }
    case 'abs-month': {
      const y = Number(el.dataset.year), m = Number(el.dataset.month);
      app.ui.absYear = y; app.ui.absMonth = m; app.ui.absSelectedDay = null;
      ensureAbsMonth(y, m, { force: true });
      render();
      break;
    }
    case 'abs-day': {
      const d = el.dataset.date;
      app.ui.absSelectedDay = app.ui.absSelectedDay === d ? null : d;
      render();
      break;
    }
    case 'abs-day-clear': app.ui.absSelectedDay = null; render(); break;
    case 'grades-filter': app.ui.gradesSem = el.dataset.value; render(); break;
    case 'toggle-past-exams': app.ui.showPastExams = !app.ui.showPastExams; render(); break;
    case 'ann-tab': app.ui.annTab = el.dataset.tab; app.ui.annOpen = null; render(); break;
    case 'ann-toggle': app.ui.annOpen = String(app.ui.annOpen) === String(el.dataset.id) ? null : el.dataset.id; render(); break;
    case 'ann-more': loadMoreAnnouncements(); break;
    case 'cal-month': {
      const y = Number(el.dataset.year), m = Number(el.dataset.month);
      app.ui.calYear = y; app.ui.calMonth = m;
      app.ui.calSelectedDay = el.dataset.today ? U.localDateStr(new Date()) : null;
      ensureCalendarMonth(y, m);
      render();
      break;
    }
    case 'cal-day': app.ui.calSelectedDay = el.dataset.date; render(); break;
    case 'grades-print': window.print(); break;
    case 'schedule-export-ics': exportScheduleIcs(); break;
    case 'toggle-planner': app.ui.plannerOpen = !app.ui.plannerOpen; render(); break;
    case 'toggle-compare':
      app.ui.compareOpen = !app.ui.compareOpen;
      if (app.ui.compareOpen && !app.compare.data && !app.compare.loading && !app.compare.error) ensureGradesCompare();
      render();
      break;
    case 'planner-target': app.ui.plannerTarget = Number(el.dataset.value) || 4.5; render(); break;
    case 'grades-export-csv': exportGradesCsv(); break;
    case 'grades-export-json': exportGradesJson(); break;
    case 'dismiss-banner': app.ui.bannerDismissed = el.dataset.key || 'request'; render(); break;
    case 'help-file-remove': {
      const idx = Number(el.dataset.index);
      if (app.help.formFiles && Number.isInteger(idx)) app.help.formFiles.splice(idx, 1);
      render();
      break;
    }
    case 'help-tab': {
      const h = app.help;
      h.tab = el.dataset.tab === 'faq' ? 'faq' : 'problems';
      render();
      if (h.tab === 'faq' && h.faq == null && !h.faqLoading) loadHelpFaq();
      break;
    }
    case 'help-refresh': {
      const h = app.help;
      if (h.tab === 'faq') loadHelpFaq();
      else if (h.selectedId != null && !h.problemLoading) openHelpProblem(h.selectedId);
      else loadHelpProblems();
      break;
    }
    case 'help-new': {
      const h = app.help;
      h.formOpen = true;
      h.formError = null;
      h.formFiles = [];
      h.formTitle = '';
      h.formContext = '';
      h.formType = 1;
      h.selectedId = null;
      h.problem = null;
      h.messages = [];
      render();
      const inp = document.querySelector('[data-input="help-title"]');
      if (inp) { try { inp.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      break;
    }
    case 'help-form-close': app.help.formOpen = false; app.help.formError = null; render(); break;
    case 'help-type': app.help.formType = Number(el.dataset.type) || 1; render(); break;
    case 'help-open': openHelpProblem(el.dataset.id); break;
    case 'help-back': {
      const h = app.help;
      h.selectedId = null;
      h.problem = null;
      h.problemError = null;
      h.messages = [];
      h.messagesError = null;
      h.problemLoading = false;
      h.messagesLoading = false;
      h.replyDraft = '';
      h.replyError = null;
      h.replying = false;
      render({ resetScroll: true });
      loadHelpProblems({ silent: true });
      break;
    }
    case 'dismiss-toast': dismissToast(el.dataset.id); break;
    default: break;
  }
}

function onClick(ev) {
  const toastEl = ev.target.closest('[data-action="dismiss-toast"]');
  if (toastEl) { dismissToast(toastEl.dataset.id); return; }
  const el = ev.target.closest('[data-route], [data-action]');
  if (!el) return;
  if (el.hasAttribute('disabled')) return;
  if (el.dataset.route) {
    ev.preventDefault();
    navigate(el.dataset.route);
    return;
  }
  const action = el.dataset.action;
  if (action) {
    if (el.tagName === 'A' && (action === 'close-popovers' || action === 'close-modal')) { /* still close */ }
    ev.preventDefault();
    handleAction(action, el);
  }
}

function onInput(ev) {
  const el = ev.target;
  if (!el || !el.dataset) return;
  if (el.dataset.input === 'conv-search') {
    app.ui.convSearch = el.value;
    render();
    return;
  }
  if (el.dataset.input === 'composer') {
    const conv = el.dataset.conv;
    app.ui.drafts[conv] = el.value;
    autoGrowTextarea(el);
    return;
  }
  if (el.dataset.input === 'help-title') {
    app.help.formTitle = el.value;
    clearHelpFormError();
    return;
  }
  if (el.dataset.input === 'help-context') {
    app.help.formContext = el.value;
    clearHelpFormError();
    return;
  }
  if (el.dataset.input === 'help-faq-search') { app.help.faqQuery = el.value; render(); return; }
  if (el.dataset.input === 'help-reply') { app.help.replyDraft = el.value; return; }
}

function clearHelpFormError() {
  if (!app.help.formError) return;
  app.help.formError = null;
  const box = document.querySelector('.help-form .alert-error');
  if (box) box.remove();
}

function onChange(ev) {
  const el = ev.target;
  if (el && el.dataset && el.dataset.input === 'grades-sort') {
    app.ui.gradesSort = el.value || 'default';
    render();
    return;
  }
  if (el && el.dataset && el.dataset.input === 'help-files') {
    handleHelpFiles(el);
    return;
  }
  if (!el || el.id !== 'import-file') return;
  const file = el.files && el.files[0];
  el.value = '';
  if (file) handleImportFile(file);
}

function onSubmit(ev) {
  if (ev.target.closest('[data-form="help-new"]')) {
    ev.preventDefault();
    submitHelpProblem();
    return;
  }
  const replyForm = ev.target.closest('[data-form="help-reply"]');
  if (replyForm) {
    ev.preventDefault();
    submitHelpReply(app.help.selectedId);
    return;
  }
  const form = ev.target.closest('[data-form="send-message"]');
  if (!form) return;
  ev.preventDefault();
  sendCurrentMessage(form.dataset.conv);
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function trapTabKey(ev, box) {
  const nodes = Array.from(box.querySelectorAll(FOCUSABLE)).filter((el) => el.getClientRects().length > 0 && !el.hidden && el.getAttribute('aria-hidden') !== 'true');
  if (!nodes.length) {
    ev.preventDefault();
    try { box.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    return;
  }
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  const active = document.activeElement;
  if (!box.contains(active)) {
    ev.preventDefault();
    (ev.shiftKey ? last : first).focus();
    return;
  }
  if (ev.shiftKey && (active === first || active === box)) {
    ev.preventDefault();
    last.focus();
  } else if (!ev.shiftKey && active === last) {
    ev.preventDefault();
    first.focus();
  }
}

function onKeydown(ev) {
  if (ev.key === 'Escape') {
    if (app.modal) { closeModal(); return; }
    if (app.ui.notifOpen || app.ui.moreOpen || app.ui.yearOpen) { app.ui.notifOpen = false; app.ui.moreOpen = false; app.ui.yearOpen = false; render(); return; }
  }
  if (ev.key === 'Tab') {
    const ov = activeOverlay();
    if (ov) {
      const box = document.getElementById(overlayId(ov));
      if (box) { trapTabKey(ev, box); return; }
    }
  }
  const el = ev.target;
  if (el && el.id === 'composer-input' && ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
    ev.preventDefault();
    sendCurrentMessage(el.dataset.conv);
  }
}

// Timers
function tickEverySecond() {
  const now = Date.now();
  document.querySelectorAll('[data-deadline]').forEach((el) => {
    const deadline = Number(el.dataset.deadline);
    if (!Number.isFinite(deadline)) return;
    const fmt = el.dataset.deadlineFmt || 'in';
    const ms = deadline - now;
    let text;
    if (fmt === 'remaining') text = ms > 0 ? U.remainingShort(ms) : t('common.just_now');
    else if (fmt === 'left') text = ms > 0 ? t('overview.next.remaining', { time: U.remainingShort(ms) }) : t('common.just_now');
    else text = ms > 0 ? t('overview.next.in', { time: U.remainingShort(ms) }) : t('common.just_now');
    if (el.textContent !== text) el.textContent = text;
  });
  document.querySelectorAll('[data-reltime]').forEach((el) => {
    const txt = U.relTime(el.dataset.reltime);
    if (el.textContent !== txt) el.textContent = txt;
  });
}

function periodicRefresh() {
  if (!app.state) return;
  if (document.hidden) return;
  if (app.route === 'overview' && !app.modal && !app.syncing) {
    const a = document.activeElement;
    const typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA');
    if (!typing) { render(); return; }
  }
  tickEverySecond();
}

function onVisibility() {
  if (document.visibilityState === 'visible') {
    refreshState({ silent: false });
    if (app.route === 'messages') refreshOpenThreadSilently();
    if (app.outbox && app.outbox.length) flushOutbox();
  }
}

function onOnline() {
  flushOutbox();
  if (app.state && app.state.authenticated && app.local.autoSync !== false) {
    setTimeout(() => autoSyncTick(), 600);
  }
  if (app.route === 'messages' && app.ui.selectedConv != null) refreshOpenThreadSilently();
}

function detectStandalone() {
  const mm = window.matchMedia ? window.matchMedia('(display-mode: standalone)').matches : false;
  return !!(mm || window.navigator.standalone === true);
}

function installApp() {
  const ev = app.installPrompt;
  if (!ev) return;
  app.installPrompt = null;
  try { ev.prompt(); } catch (e) { /* ignore */ }
  const choice = ev.userChoice;
  if (choice && typeof choice.then === 'function') {
    choice.then((res) => {
      if (res && res.outcome === 'accepted') toast(t('toast.installed'), 'success');
      render();
    }).catch(() => { render(); });
  } else {
    render();
  }
}

function setupPwa() {
  if (typeof window !== 'undefined' && window.KOMPAS_EXT) {
    app.isStandalone = false;
    return;
  }
  app.isStandalone = detectStandalone();
  document.documentElement.classList.toggle('is-standalone', app.isStandalone);
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    app.installPrompt = ev;
    if (app.state) render();
  });
  window.addEventListener('appinstalled', () => {
    app.installPrompt = null;
    app.isStandalone = true;
    document.documentElement.classList.add('is-standalone');
    try { toast(t('toast.installed'), 'success'); } catch (e) { /* ignore */ }
    render();
  });
  if (window.matchMedia) {
    const dm = window.matchMedia('(display-mode: standalone)');
    const onChange = () => {
      app.isStandalone = detectStandalone();
      document.documentElement.classList.toggle('is-standalone', app.isStandalone);
      if (app.state) render();
    };
    if (dm.addEventListener) dm.addEventListener('change', onChange);
  }
  if ('serviceWorker' in navigator) {
    const sw = navigator.serviceWorker;
    const hadController = !!sw.controller;
    sw.addEventListener('controllerchange', () => {
      // Toast when a new app version takes over.
      if (!hadController || app._updateToastShown) return;
      app._updateToastShown = true;
      toast(t('toast.update_ready'), 'info', 20000, { label: t('toast.reload'), action: 'reload-app' });
    });
    sw.register(U.appUrl('/sw.js')).catch(() => {});
  }
}

// Boot
function parseInitialRoute() {
  const { route } = parseHash();
  app.route = route;
}

async function boot() {
  applyTheme();
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', () => { if ((app.local.theme || 'system') === 'system') { applyTheme(); render(); } });
  }
  app.notifPermission = ('Notification' in window) ? Notification.permission : 'unsupported';
  parseInitialRoute();
  render();

  window.addEventListener('hashchange', handleRoute);
  document.addEventListener('error', (ev) => {
    const el = ev.target;
    if (el && el.tagName === 'IMG' && el.dataset && el.dataset.avatar) el.style.display = 'none';
  }, true);
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onKeydown);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);

  let loaded = false;
  try {
    const s = await api.state();
    applyState(s);
    loaded = true;
  } catch (e) {
    try {
      const raw = localStorage.getItem(LS_STATE);
      if (raw) { app.state = JSON.parse(raw); app.snapshotOnly = true; loaded = true; }
    } catch (err) { /* ignore */ }
  }
  if (loaded) {
    // Respect deep links on reload.
    onRouteEnter(parseHash().param, true);
    render({ resetScroll: true });
    if (pendingActive(app.authPending)) startAuthPolling();
    maybeWatchExternalSync();
  } else {
    render();
    toast(t('err.network'), 'error', 6000);
  }

  setInterval(tickEverySecond, 1000);
  setInterval(periodicRefresh, 30000);
  setInterval(() => { if (!app._externalWatch) autoSyncTick(); }, 20000);
  setInterval(autoRefreshOpenThread, 2000);
  setInterval(() => { if (app.outbox && app.outbox.length) flushOutbox(); }, 12000);
  setupPwa();
}

boot();
