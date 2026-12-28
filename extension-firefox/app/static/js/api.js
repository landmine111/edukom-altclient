// API adapter for the shared frontend, backed by the local browser core.

import { Store, nowIso } from '../../../core/store.js';
import {
  KompasSession, KompasError, AuthExpiredError, OfflineError, EdukomError,
} from '../../../core/edukom.js';
import { KompasEngine, hasAuth } from '../../../core/engine.js';

const store = new Store();
const session = new KompasSession();
const engine = new KompasEngine(store, session);

function mapError(e) {
  if (!e) return new Error('Error');
  if (e instanceof AuthExpiredError || e.authExpired) {
    const err = new Error(e.message || 'Your Edukom session has expired.');
    err.status = 401; err.code = 'session_expired'; err.authExpired = true;
    return err;
  }
  if (e instanceof OfflineError || e.offline) {
    const err = new Error(e.message || 'Edukom is unreachable right now.');
    err.status = 503; err.code = 'offline'; err.network = true; err.offline = true;
    return err;
  }
  const err = new Error(e.message || 'Error');
  err.status = e.status || (e.upstreamStatus ? 502 : 500);
  err.code = e.code || `http_${err.status}`;
  err.data = { error: err.message, code: err.code };
  return err;
}

let initPromise = null;
let initDone = false;
async function init() {
  if (initDone) return;
  if (!initPromise) {
    initPromise = (async () => {
      await store.init();
      await session.init();
      session.onTokens(() => {
        // Reset auth errors once fresh tokens arrive.
        engine.authExpired = false;
        if (session.tokens.access) store.metaSet('ext.connected_at', nowIso());
      });
      initDone = true;
    })();
  }
  return initPromise;
}

let startupSynced = false;

// Pick up tokens saved by an overlay tab when running standalone.
function refreshStandaloneSession() {
  if (session.isOverlay) return false;
  try {
    const raw = localStorage.getItem('kompas.session');
    if (!raw) {
      if (hasAuth(session)) {
        session.tokens = { access: '', refresh: '' };
        return true;
      }
      return false;
    }
    const t = JSON.parse(raw);
    const access = String((t && (t.access || t.accessToken)) || '');
    const refresh = String((t && (t.refresh || t.refreshToken)) || '');
    if (!access && !refresh) return false;
    if (access === session.tokens.access && refresh === session.tokens.refresh) return false;
    session.tokens = { access, refresh };
    engine.authExpired = false;
    if (access) store.metaSet('ext.connected_at', nowIso());
    return true;
  } catch (e) { return false; }
}

// Start one sync the first time state is requested on each page load.
function triggerStartupIfNeeded() {
  if (startupSynced) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  if (!hasAuth(session)) return null;
  startupSynced = true;
  if (engine.isRunning()) return null;
  if (!engine.start('startup')) return null;
  return engine._jobPromise;
}

// Media blobs.
const blobUrls = new Map();

async function mediaUrlFor(path) {
  const key = String(path || '');
  if (!key) return '';
  if (blobUrls.has(key)) return blobUrls.get(key);
  const cached = await store.mediaGet(key).catch(() => null);
  let blob = cached && cached.blob instanceof Blob ? cached.blob : null;
  if (!blob) {
    const out = await engine.client.getBytes(key);
    blob = new Blob([out.buffer], { type: out.contentType || 'application/octet-stream' });
    try { await store.mediaPut(key, blob); } catch (e) { /* ignore quota */ }
  }
  const url = URL.createObjectURL(blob);
  blobUrls.set(key, url);
  return url;
}

export const runtime = {
  store, session, engine, init,
  mediaUrl: mediaUrlFor,
  async exportCache() {
    await init();
    return store.exportCache();
  },
};

function wrap(fn) {
  return async (...args) => {
    await init();
    try { return await fn(...args); } catch (e) { throw mapError(e); }
  };
}

export const api = {
  state: wrap(async () => {
    refreshStandaloneSession();
    const job = triggerStartupIfNeeded();
    if (job) {
      // Wait a few seconds for first sync, then let the UI keep cached state.
      await Promise.race([job.catch(() => null), new Promise((r) => setTimeout(r, 4500))]);
    }
    return engine.buildState();
  }),
  authStatus: wrap(async () => ({
    auth: engine.authStatus(), sync: engine.jobStatus(), lastSync: store.syncLast(), time: nowIso(),
  })),
  login: wrap(async () => {
    if (!session.isOverlay) {
      try { window.open('https://ucenik.edukom.org/', '_blank', 'noopener'); } catch (e) { /* ignore */ }
    }
    return { pending: null, auth: engine.authStatus() };
  }),
  cancelLogin: wrap(async () => ({ ok: true, auth: engine.authStatus() })),
  logout: wrap(async (clearCache = false) => {
    await session.logout();
    if (clearCache) await engine.clearCache();
    return { ok: true, auth: engine.authStatus() };
  }),
  switchYear: wrap((yearId) => engine.switchYear(yearId)),
  startSync: wrap(async (auto = false) => {
    if (!hasAuth(session)) {
      const err = new Error('Not connected to Edukom.');
      err.status = 401; err.code = 'not_connected';
      throw err;
    }
    const started = engine.start(auto ? 'auto' : 'manual');
    return { started, sync: engine.jobStatus() };
  }),
  syncStatus: wrap(async () => ({ sync: engine.jobStatus(), lastSync: store.syncLast() })),
  realtimeJoin: wrap(async () => ({ ok: true })),
  realtimeStatus: wrap(async () => ({
    enabled: false, started: false, proxy: false, subscribers: 0,
    connected: { conversation: false, helpdesk: false, notifications: false },
  })),
  gradesCompare: wrap(async () => engine.gradesCompare()),
  thread: wrap(async (id, refresh = 1) => {
    if (!refresh) {
      const cached = store.threadGet(String(id));
      if (cached) return { conversationId: String(id), messages: cached.payload, fetchedAt: cached.fetched_at, cached: true, offline: false };
      const err = new Error('Conversation is not cached yet.');
      err.status = 404; err.code = 'not_cached';
      throw err;
    }
    const result = await engine.refreshThread(id, { allowCache: true });
    return { conversationId: String(id), ...result };
  }),
  markThreadSeen: wrap(async (id) => {
    store.metaSet(`read.${id}`, nowIso());
    return { ok: true };
  }),
  sendMessage: wrap((conversationId, content) => engine.sendMessage(conversationId, content)),
  seenNotification: wrap((id) => engine.markNotificationSeen(id)),
  markChangesSeen: wrap(async (ids) => engine.markChangesSeen(ids)),
  scheduleWeek: wrap((start, refresh = 1) => engine.getScheduleWeek(start, Boolean(refresh))),
  absenceMonth: wrap((year, month, refresh = 1) => engine.getAbsenceMonth(year, month, Boolean(refresh))),
  eventsRange: wrap((start, end) => engine.getEventsRange(start, end)),
  announcementsMore: wrap((archive, skip) => engine.getMoreAnnouncements(archive, skip)),
  helpFaq: wrap((refresh = 1) => engine.getHelpFaq(Boolean(refresh))),
  helpProblems: wrap((skip = 0, status = 0, refresh = 1) => engine.getHelpProblems(skip, status, Boolean(refresh))),
  helpProblem: wrap((id, refresh = 1) => engine.getHelpProblem(id, Boolean(refresh))),
  helpProblemMessages: wrap((id, skip = 0, take = 50, refresh = 1) => engine.getHelpProblemMessages(id, skip, take, Boolean(refresh))),
  createHelpProblem: wrap((payload) => engine.createHelpProblem(payload)),
  replyHelpProblem: wrap((id, content) => engine.replyHelpProblem(id, content)),
  importCache: wrap(async (data) => {
    try {
      const result = store.importCache(data || {});
      return { ok: true, ...result };
    } catch (e) {
      const err = new Error(e.message || 'Not a Kompas cache export.');
      err.status = 400; err.code = 'bad_import';
      throw err;
    }
  }),
  clearCache: wrap(() => engine.clearCache()),
  health: wrap(async () => ({ ok: true, version: 'ext-0.4.8', time: nowIso() })),
};
