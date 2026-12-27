// IndexedDB storage for the extension, mirrored in memory.

export function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const DB_NAME = 'kompas-ext';
const DB_VERSION = 1;
const KEY_STORES = {
  meta: null,
  resources: 'name',
  threads: 'conversation_id',
  schedule_weeks: 'week_start',
  absence_months: 'month_key',
  changes: 'id',
  snapshots: 'year_id',
  media: 'path',
};

let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, keyPath] of Object.entries(KEY_STORES)) {
        if (!db.objectStoreNames.contains(name)) {
          if (keyPath) db.createObjectStore(name, { keyPath });
          else db.createObjectStore(name);
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
  return dbPromise;
}

async function idbGetAll(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAllWithKeys(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const out = [];
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (cur) { out.push({ key: cur.key, value: cur.value }); cur.continue(); }
      else resolve(out);
    };
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(storeName, value, key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    if (key !== undefined) store.put(value, key); else store.put(value);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function idbDelete(storeName, key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function idbClear(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

function queuePersist(promise) {
  // Persistence is fire-and-forget; quota errors are ignored because memory stays authoritative.
  promise.catch(() => null);
}

export class Store {
  constructor() {
    this.meta = new Map();
    this.resources = new Map();
    this.threads = new Map();
    this.scheduleWeeks = new Map();
    this.absenceMonths = new Map();
    this.changes = [];
    this.snapshots = new Map();
    this.media = new Map();
    this._nextChangeId = 1;
    this._ready = false;
  }

  async init() {
    if (this._ready) return;
    try {
      const metaRows = await idbGetAllWithKeys('meta');
      for (const row of metaRows) this.meta.set(row.key, row.value);
      for (const row of await idbGetAll('resources')) this.resources.set(row.name, row);
      for (const row of await idbGetAll('threads')) this.threads.set(String(row.conversation_id), row);
      for (const row of await idbGetAll('schedule_weeks')) this.scheduleWeeks.set(row.week_start, row);
      for (const row of await idbGetAll('absence_months')) this.absenceMonths.set(row.month_key, row);
      const changes = await idbGetAll('changes');
      this.changes = changes.sort((a, b) => (a.id || 0) - (b.id || 0));
      if (this.changes.length) this._nextChangeId = Math.max(...this.changes.map((c) => Number(c.id) || 0)) + 1;
      for (const row of await idbGetAll('snapshots')) this.snapshots.set(String(row.year_id), row);
      for (const row of await idbGetAll('media')) this.media.set(row.path, row);
    } catch (e) { /* storage may be unavailable (private mode); continue in memory */ }
    this._ready = true;
  }

  // Metadata
  metaGet(key) {
    return this.meta.has(key) ? this.meta.get(key) : null;
  }
  metaSet(key, value) {
    this.meta.set(key, value);
    queuePersist(idbPut('meta', value, key));
  }
  metaDelete(...keys) {
    for (const key of keys) {
      this.meta.delete(key);
      queuePersist(idbDelete('meta', key));
    }
  }
  metaGetJson(key, def = null) {
    const raw = this.metaGet(key);
    if (raw === null || raw === undefined) return def;
    if (typeof raw !== 'string') return raw;
    try { return JSON.parse(raw); } catch (e) { return def; }
  }
  metaSetJson(key, value) {
    this.metaSet(key, JSON.stringify(value));
  }
  metaPrefix(prefix) {
    const out = {};
    for (const [k, v] of this.meta.entries()) if (String(k).startsWith(prefix)) out[k] = v;
    return out;
  }

  // Cached resources
  _resourceRow(row) {
    if (!row) return null;
    return {
      name: row.name,
      payload: row.payload === undefined ? null : row.payload,
      raw: row.raw === undefined ? null : row.raw,
      fetched_at: row.fetched_at || null,
      last_error: row.last_error || null,
      error_at: row.error_at || null,
    };
  }
  resourceGet(name) {
    return this._resourceRow(this.resources.get(name));
  }
  resourcesAll() {
    const out = {};
    for (const [name, row] of this.resources.entries()) out[name] = this._resourceRow(row);
    return out;
  }
  resourceSave(name, payload, raw = null, fetchedAt = null) {
    const fetched = fetchedAt || nowIso();
    const row = { name, payload, raw: raw === undefined ? null : raw, fetched_at: fetched, last_error: null, error_at: null };
    this.resources.set(name, row);
    queuePersist(idbPut('resources', row));
    return fetched;
  }
  resourceSetError(name, error) {
    const row = this.resources.get(name);
    if (!row) return;
    row.last_error = String(error || '').slice(0, 400);
    row.error_at = nowIso();
    queuePersist(idbPut('resources', row));
  }
  resourceDelete(name) {
    this.resources.delete(name);
    queuePersist(idbDelete('resources', name));
  }

  // Conversation threads
  threadSave(conversationId, payload, fetchedAt = null) {
    const fetched = fetchedAt || nowIso();
    const row = { conversation_id: String(conversationId), payload, fetched_at: fetched };
    this.threads.set(row.conversation_id, row);
    queuePersist(idbPut('threads', row));
    return fetched;
  }
  threadGet(conversationId) {
    const row = this.threads.get(String(conversationId));
    return row ? { conversation_id: row.conversation_id, payload: row.payload, fetched_at: row.fetched_at } : null;
  }
  threadIds() { return [...this.threads.keys()]; }

  // Schedule weeks
  scheduleWeekSave(weekStart, payload, fetchedAt = null) {
    const fetched = fetchedAt || nowIso();
    const row = { week_start: String(weekStart), payload, fetched_at: fetched };
    this.scheduleWeeks.set(row.week_start, row);
    queuePersist(idbPut('schedule_weeks', row));
    return fetched;
  }
  scheduleWeekGet(weekStart) {
    const row = this.scheduleWeeks.get(String(weekStart));
    return row ? { week_start: row.week_start, payload: row.payload, fetched_at: row.fetched_at } : null;
  }
  scheduleWeekCount() { return this.scheduleWeeks.size; }

  // Absence months
  absenceMonthSave(monthKey, payload, fetchedAt = null) {
    const fetched = fetchedAt || nowIso();
    const row = { month_key: String(monthKey), payload, fetched_at: fetched };
    this.absenceMonths.set(row.month_key, row);
    queuePersist(idbPut('absence_months', row));
    return fetched;
  }
  absenceMonthGet(monthKey) {
    const row = this.absenceMonths.get(String(monthKey));
    return row ? { month_key: row.month_key, payload: row.payload, fetched_at: row.fetched_at } : null;
  }

  // Change feed
  changesAddMany(changes) {
    const created = nowIso();
    let added = 0;
    for (const ch of changes || []) {
      const row = {
        id: this._nextChangeId++,
        kind: String(ch.kind || 'info'),
        title: String(ch.title || ''),
        detail: String(ch.detail || ''),
        data: ch.data || {},
        created_at: ch.created_at || created,
        seen: 0,
      };
      this.changes.push(row);
      queuePersist(idbPut('changes', row));
      added++;
    }
    return added;
  }
  changesList(limit = 40, onlyUnseen = false) {
    return this.changes
      .filter((c) => !onlyUnseen || !c.seen)
      .slice()
      .sort((a, b) => (b.id || 0) - (a.id || 0))
      .slice(0, limit)
      .map((r) => ({
        id: r.id, kind: r.kind, title: r.title, detail: r.detail,
        data: r.data || {}, created_at: r.created_at, seen: Boolean(r.seen),
      }));
  }
  changesUnseenCount() { return this.changes.filter((c) => !c.seen).length; }
  changesMarkSeen(ids = null) {
    let marked = 0;
    for (const row of this.changes) {
      const hit = ids && ids.length ? ids.map(String).includes(String(row.id)) : true;
      if (hit && !row.seen) {
        row.seen = 1;
        marked++;
        queuePersist(idbPut('changes', row));
      }
    }
    return marked;
  }

  // Sync runs
  syncRunStart(trigger, startedAt = null) {
    this._currentRun = {
      id: (Number(this.metaGet('sync.next_run_id') || 0) || 0) + 1,
      started_at: startedAt || nowIso(),
      finished_at: null,
      trigger,
      status: 'running',
      summary: {},
    };
    this.metaSet('sync.next_run_id', String(this._currentRun.id));
    return this._currentRun.id;
  }
  syncRunFinish(runId, status, summary, finishedAt = null) {
    const finished = finishedAt || nowIso();
    const run = {
      id: runId || (this._currentRun && this._currentRun.id) || 0,
      started_at: (this._currentRun && this._currentRun.started_at) || finished,
      finished_at: finished,
      trigger: (this._currentRun && this._currentRun.trigger) || 'manual',
      status,
      summary: summary || {},
    };
    this._currentRun = null;
    this.metaSetJson('sync.last', run);
    const runs = this.metaGetJson('sync.runs', []) || [];
    runs.push(run);
    while (runs.length > 25) runs.shift();
    this.metaSetJson('sync.runs', runs);
  }
  syncLast() {
    return this.metaGetJson('sync.last', null);
  }
  syncRecent(limit = 10) {
    const runs = this.metaGetJson('sync.runs', []) || [];
    return runs.slice(-limit).reverse();
  }

  // School-year snapshots
  yearSnapshotSave(yearId, name, snapshot) {
    const saved = nowIso();
    const row = { year_id: String(yearId), name: name || '', saved_at: saved, snapshot };
    this.snapshots.set(row.year_id, row);
    queuePersist(idbPut('snapshots', row));
    return saved;
  }
  yearSnapshotGet(yearId) {
    const row = this.snapshots.get(String(yearId));
    return row ? { year_id: row.year_id, name: row.name, saved_at: row.saved_at, snapshot: row.snapshot } : null;
  }
  yearSnapshots() {
    const rows = [...this.snapshots.values()].sort((a, b) => String(b.year_id).localeCompare(String(a.year_id), undefined, { numeric: true }));
    return rows.map((row) => {
      const snap = row.snapshot || {};
      const res = snap.resources || {};
      const grades = res.grades && res.grades.payload;
      return { year_id: row.year_id, name: row.name, saved_at: row.saved_at, grades: grades && typeof grades === 'object' ? grades : null };
    });
  }

  // Cache maintenance
  resetCache(clearRead = true) {
    for (const name of [...this.resources.keys()]) { this.resources.delete(name); queuePersist(idbDelete('resources', name)); }
    for (const cid of [...this.threads.keys()]) { this.threads.delete(cid); queuePersist(idbDelete('threads', cid)); }
    for (const wk of [...this.scheduleWeeks.keys()]) { this.scheduleWeeks.delete(wk); queuePersist(idbDelete('schedule_weeks', wk)); }
    for (const mk of [...this.absenceMonths.keys()]) { this.absenceMonths.delete(mk); queuePersist(idbDelete('absence_months', mk)); }
    for (const ch of this.changes) queuePersist(idbDelete('changes', ch.id));
    this.changes = [];
    this._nextChangeId = 1;
    for (const key of [...this.meta.keys()]) {
      if (String(key).startsWith('help.') || (clearRead && String(key).startsWith('read.'))) {
        this.meta.delete(key); queuePersist(idbDelete('meta', key));
      }
    }
    for (const key of ['sync.has_synced', 'sync.last_result', 'sync.last_summary', 'cache.schema']) this.metaDelete(key);
  }

  stats() {
    let size = 0;
    try {
      const exported = JSON.stringify(this.exportCache());
      size = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(exported).length : exported.length;
    } catch (e) { size = 0; }
    return {
      db_size_bytes: size,
      counts: {
        resources: this.resources.size,
        threads: this.threads.size,
        schedule_weeks: this.scheduleWeeks.size,
        absence_months: this.absenceMonths.size,
        changes: this.changes.length,
        sync_runs: (this.metaGetJson('sync.runs', []) || []).length,
      },
    };
  }

  exportCache() {
    const resources = {};
    for (const [name, row] of this.resources.entries()) {
      resources[name] = { payload: row.payload, raw: row.raw === undefined ? null : row.raw, fetched_at: row.fetched_at };
    }
    const threads = {};
    for (const [cid, row] of this.threads.entries()) threads[cid] = { payload: row.payload, fetched_at: row.fetched_at };
    const weeks = {};
    for (const [wk, row] of this.scheduleWeeks.entries()) weeks[wk] = { payload: row.payload, fetched_at: row.fetched_at };
    const months = {};
    for (const [mk, row] of this.absenceMonths.entries()) months[mk] = { payload: row.payload, fetched_at: row.fetched_at };
    const changes = this.changes.map((r) => ({ kind: r.kind, title: r.title, detail: r.detail, data: r.data || {}, created_at: r.created_at, seen: Boolean(r.seen) }));
    const runs = (this.metaGetJson('sync.runs', []) || []).map((r) => ({ started_at: r.started_at, finished_at: r.finished_at, trigger: r.trigger, status: r.status, summary: r.summary || {} }));
    return {
      format: 'kompas-cache', version: 1, exported_at: nowIso(),
      resources, threads, schedule_weeks: weeks, absence_months: months, changes, sync_runs: runs,
    };
  }

  importCache(data, withHistory = false) {
    if (!data || typeof data !== 'object' || data.format !== 'kompas-cache') throw new Error('Not a Kompas cache export.');
    if (!data.resources || typeof data.resources !== 'object') throw new Error('Cache export has no resources.');
    const now = nowIso();
    let rCount = 0; let tCount = 0;
    for (const [name, entry] of Object.entries(data.resources)) {
      if (!entry || typeof entry !== 'object') continue;
      let payload = entry.payload;
      if (payload === undefined && 'data' in entry) payload = entry.data;
      this.resourceSave(name, payload, entry.raw === undefined ? null : entry.raw, entry.fetched_at || now);
      rCount++;
    }
    for (const [cid, entry] of Object.entries(data.threads || {})) {
      if (!entry || typeof entry !== 'object') continue;
      this.threadSave(cid, entry.payload, entry.fetched_at || now);
      tCount++;
    }
    for (const [wk, entry] of Object.entries(data.schedule_weeks || {})) {
      if (entry && typeof entry === 'object') this.scheduleWeekSave(wk, entry.payload, entry.fetched_at || now);
    }
    for (const [mk, entry] of Object.entries(data.absence_months || {})) {
      if (entry && typeof entry === 'object') this.absenceMonthSave(mk, entry.payload, entry.fetched_at || now);
    }
    if (withHistory) {
      for (const ch of data.changes || []) if (ch && typeof ch === 'object') this.changesAddMany([ch]);
      const runs = (data.sync_runs || []).filter((r) => r && typeof r === 'object');
      if (runs.length) {
        this.metaSetJson('sync.runs', runs.slice(-25));
        this.metaSetJson('sync.last', runs[runs.length - 1]);
      }
    }
    this.metaSet('cache.schema', '2');
    return { resources: rCount, threads: tCount };
  }

  async clearAll() {
    this.resetCache(true);
    this.snapshots.clear();
    this.media.clear();
    for (const s of ['snapshots', 'media']) queuePersist(idbClear(s));
    this.meta.clear();
    try {
      const db = await openDb();
      for (const s of Object.keys(KEY_STORES)) {
        await new Promise((resolve) => {
          const tx = db.transaction(s, 'readwrite');
          tx.objectStore(s).clear();
          tx.oncomplete = resolve;
          tx.onerror = resolve;
        });
      }
    } catch (e) { /* ignore */ }
  }

  // Media cache
  async mediaGet(path) {
    if (this.media.has(path)) return this.media.get(path);
    return null;
  }
  async mediaPut(path, blob) {
    const row = { path, blob, fetched_at: nowIso() };
    this.media.set(path, row);
    const keys = [...this.media.keys()];
    if (keys.length > 80) {
      for (const old of keys.slice(0, keys.length - 80)) {
        this.media.delete(old);
        queuePersist(idbDelete('media', old));
      }
    }
    try { await idbPut('media', row); } catch (e) { /* quota */ }
  }
  async mediaClear() {
    this.media.clear();
    try { await idbClear('media'); } catch (e) { /* ignore */ }
  }
}
