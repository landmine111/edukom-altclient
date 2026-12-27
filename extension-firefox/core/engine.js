// Sync engine, state builder and Edukom operations, ported from kompas/sync.py and state.py.

import * as N from './normalize.js';
import { detectChanges } from './changes.js';
import { nowIso } from './store.js';
import {
  EdukomError, OfflineError, AuthExpiredError, EdukomClient,
} from './edukom.js';

export const CORE_RESOURCES = ['profile', 'settings', 'header', 'system_version'];
export const SECONDARY_RESOURCES = [
  'student_card', 'grades', 'grades_recent', 'absences_stats', 'absences_recent', 'absences_calendar',
  'schedule', 'schedule_today', 'exams', 'assessments_dashboard',
  'announcements_active', 'announcements_archive', 'literature', 'activities', 'events',
  'conversations', 'unread_messages', 'notifications_count', 'notifications',
];
const SLOW_RESOURCES = new Set(['literature', 'activities', 'system_version', 'announcements_archive']);
const LIGHT_RESOURCES = new Set(['conversations', 'unread_messages']);
const WEEKDAYS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function pad2(v) { return String(v).padStart(2, '0'); }
function isoZ(d) { return new Date(d).toISOString(); }
function jsDateString(d) {
  const idx = (d.getDay() + 6) % 7;
  return `${WEEKDAYS_EN[idx]} ${MONTHS_EN[d.getMonth()]} ${pad2(d.getDate())} ${d.getFullYear()}`;
}
function monthKey(year, month) { return `${String(year).padStart(4, '0')}-${pad2(month)}`; }
function monthBounds(year, month) {
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0);
  return { start, end, startStr: N.dateLocalStr(start), endStr: N.dateLocalStr(end) };
}
function defaultGrades() {
  return {
    courses: [], classFinalGrades: [], canDownloadCertificate: false,
    overallAverage: null, overallRounded: null, roundedSum: 0, roundedCount: 0,
    courseAverage: null, finalAverage: null, totalGrades: 0, courseCount: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, hasData: false,
  };
}
function defaultAbsences() { return { behaviour: '', justified: 0, unjustified: 0, nonJustified: 0, total: 0 }; }

function repairGrades(grades) {
  if (!grades || typeof grades !== 'object' || 'overallRounded' in grades) return grades || defaultGrades();
  const out = { ...grades };
  const courses = [];
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const subjectFinals = [];
  const rawFinals = [];
  let totalGrades = 0;
  const vals = (items) => (items || []).filter((g) => g && typeof g === 'object' && typeof g.value === 'number' && g.value >= 1 && g.value <= 5).map((g) => Math.trunc(g.value));
  for (const rawC of grades.courses || []) {
    if (!rawC || typeof rawC !== 'object') continue;
    const c = { ...rawC };
    const values = vals(c.grades);
    const finals = vals(c.finalGrades);
    const round = (arr) => {
      if (!arr.length) return null;
      const n = arr.length; const total = arr.reduce((a, b) => a + b, 0);
      return Math.max(1, Math.min(5, Math.floor((2 * total + n) / (2 * n))));
    };
    const mean = (arr) => arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100 : null;
    const rounded = round(values);
    const apiFinal = finals.length ? finals[finals.length - 1] : null;
    const effective = apiFinal !== null ? apiFinal : rounded;
    c.average = mean(values); c.roundedGrade = rounded; c.finalGrade = effective;
    c.finalFromApi = apiFinal !== null; c.finalAverage = mean(finals); c.gradeCount = values.length;
    for (const v of values) distribution[v] = (distribution[v] || 0) + 1;
    totalGrades += values.length;
    rawFinals.push(...finals);
    if (effective !== null && effective !== undefined) subjectFinals.push(effective);
    courses.push(c);
  }
  const round = (arr) => {
    if (!arr.length) return null;
    const n = arr.length; const total = arr.reduce((a, b) => a + b, 0);
    return Math.max(1, Math.min(5, Math.floor((2 * total + n) / (2 * n))));
  };
  const mean = (arr) => arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100 : null;
  out.courses = courses;
  out.classFinalGrades = grades.classFinalGrades || [];
  out.canDownloadCertificate = Boolean(grades.canDownloadCertificate);
  out.overallAverage = mean(subjectFinals);
  out.overallRounded = round(subjectFinals);
  out.roundedSum = subjectFinals.reduce((a, b) => a + b, 0);
  out.roundedCount = subjectFinals.length;
  out.courseAverage = mean(courses.map((c) => c.average).filter((v) => v !== null && v !== undefined));
  out.finalAverage = mean(rawFinals);
  out.totalGrades = totalGrades;
  out.courseCount = courses.length;
  out.distribution = distribution;
  out.hasData = courses.length > 0;
  return out;
}

function validBase64(b64) {
  try {
    const bin = atob(b64);
    return bin.length;
  } catch (e) { return -1; }
}

export class KompasEngine {
  constructor(store, session) {
    this.store = store;
    this.session = session;
    this.client = new EdukomClient(session);
    this.settings = {
      sync_interval_minutes: 10,
      slow_refresh_minutes: 60,
    };
    this._running = false;
    this._jobPromise = null;
    this._job = { running: false };
    this._lastResult = null;
    this.authExpired = false;
    this._realtime = { enabled: false, connected: { conversation: false, helpdesk: false, notifications: false } };
  }

  // Auth and request context
  claims() { return this.session.claims(); }
  publicClaims() {
    const c = this.claims();
    const keys = ['fullName', 'unique_name', 'selectedRole', 'availableRoles', 'selectedSchoolYearId', 'selectedSchoolId', 'selectedStudentRegisterBookId', 'personId', 'role', 'exp'];
    const out = {};
    for (const k of keys) if (k in c) out[k] = c[k];
    if (typeof out.role === 'string') out.role = [out.role];
    return out;
  }
  authStatus() {
    const claims = this.claims();
    const profileRow = this.store.resourceGet('profile');
    const profile = (profileRow && profileRow.payload) || {};
    const savedAt = this.store.metaGet('ext.connected_at');
    if (!savedAt && hasAuth(this.session)) this.store.metaSet('ext.connected_at', nowIso());
    return {
      authenticated: hasAuth(this.session),
      expired: this.authExpired,
      email: String(claims.unique_name || profile.email || ''),
      email_hint: '',
      connected_at: this.store.metaGet('ext.connected_at') || null,
      claims: this.publicClaims(),
      pending: null,
      effective_login_mode: 'device',
      has_password: false,
      has_email: true,
    };
  }
  storeHasData() {
    for (const row of Object.values(this.store.resourcesAll())) {
      if (row.payload !== null && row.payload !== undefined && row.payload !== '' && !(Array.isArray(row.payload) && !row.payload.length) && !(typeof row.payload === 'object' && !Array.isArray(row.payload) && !Object.keys(row.payload).length)) return true;
    }
    return false;
  }
  publicConfig() {
    return {
      version: 'ext-0.4.2',
      api_base: 'https://ucenik.edukom.org',
      api_host: 'ucenik.edukom.org',
      login_mode: 'device',
      effective_login_mode: 'device',
      has_email: true,
      has_password: false,
      email_hint: String(this.claims().unique_name || ''),
      headless: false,
      sync_interval_minutes: this.settings.sync_interval_minutes,
      browser_timeout_seconds: 60,
      base_path: '',
      gate_enabled: false,
      browser_login: false,
      slow_refresh_minutes: this.settings.slow_refresh_minutes,
      realtime_enabled: false,
      session_keepalive_minutes: 0,
      extension: true,
    };
  }
  _ctx(profile = null, header = null) {
    const claims = this.claims();
    if (!profile) {
      const row = this.store.resourceGet('profile');
      profile = row ? row.payload : {};
    }
    if (!header) {
      const row = this.store.resourceGet('header');
      header = row ? row.payload : {};
    }
    profile = profile || {};
    header = header || {};
    const pick = (claimKey, headerKey) => {
      let val = claims[claimKey];
      if (val === null || val === undefined || val === '' || val === 0 || val === '0') val = header[headerKey];
      const n = parseInt(val, 10);
      return Number.isFinite(n) ? n : 0;
    };
    return {
      userId: String(claims.nameid || profile.id || ''),
      fullName: String(claims.fullName || profile.fullName || ''),
      email: String(claims.unique_name || profile.email || ''),
      registerBookId: pick('selectedStudentRegisterBookId', 'registerBookId'),
      schoolYearId: pick('selectedSchoolYearId', 'yearId'),
      schoolId: pick('selectedSchoolId', 'schoolId'),
      personId: String(claims.personId || ''),
    };
  }
  _currentCtx() { return this._ctx(); }

  // Context and year helpers
  _isFreshEnough(name, minutes) {
    if (!minutes || minutes <= 0) return false;
    const row = this.store.resourceGet(name);
    if (!row || !row.fetched_at) return false;
    const t = Date.parse(row.fetched_at);
    return Number.isFinite(t) && (Date.now() - t) < minutes * 60000;
  }
  _yearCatalog() {
    const raw = this.store.metaGet('years.catalog');
    if (!raw) return [];
    try { const d = typeof raw === 'string' ? JSON.parse(raw) : raw; return Array.isArray(d) ? d : []; } catch (e) { return []; }
  }
  _rememberYears(years) {
    const catalog = {};
    for (const y of this._yearCatalog()) if (y && typeof y === 'object' && y.id !== null && y.id !== undefined) catalog[String(y.id)] = { ...y };
    for (const y of years || []) {
      if (!y || typeof y !== 'object' || y.id === null || y.id === undefined) continue;
      const merged = { ...(catalog[String(y.id)] || {}) };
      for (const [k, v] of Object.entries(y)) {
        if (v === null || v === undefined || v === '') continue;
        if (v === '?' && merged[k] !== null && merged[k] !== undefined && merged[k] !== '' && merged[k] !== '?') continue;
        merged[k] = v;
      }
      catalog[String(y.id)] = merged;
    }
    const ordered = Object.values(catalog).sort((a, b) => (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0));
    this.store.metaSet('years.catalog', JSON.stringify(ordered));
  }
  currentYear() {
    const claims = this.claims();
    const yearId = String(claims.selectedSchoolYearId || '');
    const row = this.store.resourceGet('header');
    const header = row && row.payload && typeof row.payload === 'object' ? row.payload : {};
    let name = '';
    if (String(header.yearId || '') === yearId) name = String(header.yearName || '');
    if (!name) {
      for (const y of [...(header.years || []), ...this._yearCatalog()]) {
        if (y && typeof y === 'object' && String(y.id) === yearId && y.name) { name = String(y.name); break; }
      }
    }
    return { yearId, name };
  }
  archiveSnapshot() {
    const { yearId, name } = this.currentYear();
    if (!yearId) return null;
    try {
      this.store.yearSnapshotSave(yearId, name, this.store.exportCache());
      return yearId;
    } catch (e) { return null; }
  }

  // Sync
  isRunning() { return this._running; }
  jobStatus() {
    return { ...this._job, last_result: this._lastResult };
  }
  _jobUpdate(patch) { Object.assign(this._job, patch); }
  start(trigger = 'manual') {
    if (!hasAuth(this.session)) return false;
    if (this._running) return false;
    this._running = true;
    this._job = {
      running: true, trigger, started_at: nowIso(), stage: 'starting', done: 0,
      total: CORE_RESOURCES.length + SECONDARY_RESOURCES.length, updated: [], failed: [],
    };
    this._jobPromise = this._runJob(trigger).finally(() => {
      this._running = false;
      this._jobPromise = null;
    });
    return true;
  }
  async waitIdle(timeoutMs = 40000) {
    if (!this._jobPromise) return true;
    await Promise.race([this._jobPromise.catch(() => null), new Promise((r) => setTimeout(r, timeoutMs))]);
    return !this._running;
  }
  async _runJob(trigger) {
    try {
      await this._run(trigger);
    } catch (e) {
      const ts = nowIso();
      const result = {
        ok: false, status: 'error', trigger, started_at: ts, finished_at: ts, duration_ms: 0,
        updated: [], updatedCount: 0,
        failed: [{ resource: 'sync', error: `${e && e.name ? e.name : 'Error'}: ${e && e.message ? e.message : e}`, kind: 'app' }],
        failedCount: 1, offline: false, auth_expired: false, changes_count: 0, changes: [],
        message: e && e.message ? e.message : 'Sync failed.',
      };
      this._lastResult = result;
      Object.assign(this._job, { running: false, finished_at: ts, stage: 'error', result });
    }
  }
  _classifyError(e) {
    if (e instanceof AuthExpiredError || (e && e.authExpired)) return { ok: false, kind: 'auth', error: e.message || 'Not connected to Edukom.' };
    if (e instanceof OfflineError || (e && e.offline)) return { ok: false, kind: 'offline', error: e.message || 'Edukom is unreachable.', relay: false };
    if (e instanceof EdukomError || (e && e.upstreamStatus !== undefined && e.status)) {
      const msg = e.upstreamStatus ? `HTTP ${e.upstreamStatus}: ${e.message}` : (e.message || 'Edukom error');
      return { ok: false, kind: 'api', error: msg };
    }
    return { ok: false, kind: 'app', error: `${e && e.name ? e.name : 'Error'}: ${e && e.message ? e.message : e}` };
  }
  async _parallelFetch(tasks) {
    const entries = Object.entries(tasks);
    const results = {};
    if (!entries.length) return results;
    let idx = 0;
    const worker = async () => {
      while (idx < entries.length) {
        const [name, fn] = entries[idx++];
        try {
          const out = await fn();
          results[name] = { ok: true, payload: out.payload, raw: out.raw === undefined ? null : out.raw, meta: out.meta || {} };
        } catch (e) {
          results[name] = this._classifyError(e);
        }
        this._jobUpdate({ done: (this._job.done || 0) + 1 });
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, entries.length) }, worker));
    return results;
  }
  _fetchCoreTasks(claims) {
    const client = this.client;
    return {
      profile: async () => {
        const raw = await client.get('/api/User/GetMyAccountDetails');
        return { payload: N.normalizeProfile(raw), raw };
      },
      settings: async () => {
        const raw = await client.get('/api/usersetting');
        return { payload: N.normalizeSettings(raw), raw };
      },
      header: async () => {
        const raw = await client.get('/api/userSetting/headerItems');
        const row = this.store.resourceGet('settings');
        const cachedSettings = row ? row.payload : null;
        return { payload: N.normalizeHeader(raw, claims, cachedSettings), raw };
      },
      system_version: async () => {
        const raw = await client.get('/api/SystemVersion/Last');
        return { payload: N.normalizeSystem(raw), raw };
      },
    };
  }
  _fetchSecondaryTasks(ctx) {
    const client = this.client;
    const today = new Date();
    const now = new Date();
    const ws = N.mondayOf(today);
    const mb = monthBounds(today.getFullYear(), today.getMonth() + 1);
    const registerId = ctx.registerBookId || 0;
    const schoolId = ctx.schoolId || 0;
    const schoolYearId = ctx.schoolYearId || 0;
    const needIds = (...values) => { if (!values.every(Boolean)) throw new EdukomError('Student context ids are missing from the Edukom session.', 0, 'missing_context'); };
    return {
      student_card: async () => {
        needIds(registerId);
        const raw = await client.get('/api/Student/GetStudentWithParents', { studentRegisterBookId: registerId });
        return { payload: N.normalizeStudentCard(raw), raw };
      },
      grades: async () => {
        const raw = await client.get('/api/StudentCourseGrade/GetAllStudentGrades');
        return { payload: N.normalizeGrades(raw), raw };
      },
      grades_recent: async () => {
        const raw = await client.get('/api/StudentCourseGrade/GetMyGradesForDasahboard', { skip: 0, take: 15 });
        return { payload: N.normalizeRecentGrades(raw), raw };
      },
      absences_stats: async () => {
        needIds(registerId);
        const raw = await client.get('/api/StudentAbsence/GetAllStudentAbsences', { studentRegisterBookId: registerId });
        return { payload: N.normalizeAbsencesStats(raw), raw };
      },
      absences_recent: async () => {
        const raw = await client.get('/api/StudentAbsence/GetMyAbsencesForDashboard', { skip: 0, take: 15 });
        return { payload: N.normalizeAbsencesRecent(raw), raw };
      },
      absences_calendar: async () => {
        needIds(registerId, schoolYearId);
        const raw = await client.post('/api/StudentAbsence/GetStudentAbsenceForGroupCourse', {
          studentRegisterBookId: registerId,
          schoolYearId,
          dateFrom: `${mb.startStr}T00:00:00`,
          dateTo: `${mb.endStr}T23:59:59`,
        });
        return { payload: N.normalizeAbsenceCalendar(raw), raw, meta: { month_key: monthKey(today.getFullYear(), today.getMonth() + 1) } };
      },
      schedule: async () => {
        const startDt = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate(), 0, 0, 0);
        const raw = await client.get('/api/GroupCourseSchedule/GroupOrTeacherSchedule', {
          startDate: isoZ(startDt), groupId: '', teacherId: '',
        });
        return { payload: N.normalizeScheduleWeek(raw, ws), raw, meta: { week_start: N.dateLocalStr(ws) } };
      },
      schedule_today: async () => {
        const raw = await client.get('/api/GroupCourseSchedule/GetScheduleDependentOnRole', { date: jsDateString(today) });
        return { payload: N.normalizeScheduleToday(raw), raw, meta: { date: N.dateLocalStr(today) } };
      },
      exams: async () => {
        const raw = await client.get('/api/CourseAssesmentOnSchedule/GetMyCourseAssesmentOnSchedule', { currentDate: isoZ(now) });
        return { payload: N.normalizeExams(raw), raw };
      },
      assessments_dashboard: async () => {
        const raw = await client.get('/api/CourseAssesmentOnSchedule/GetMyAnnoucementsForDashboard', { skip: 0, take: 10 });
        return { payload: N.normalizeExams(raw), raw };
      },
      announcements_active: async () => {
        const raw = await client.get('/api/Annoucement/GetAnnoucements', { skip: 0, isArchive: 'false' });
        return { payload: N.normalizeAnnouncements(raw), raw };
      },
      announcements_archive: async () => {
        const raw = await client.get('/api/Annoucement/GetAnnoucements', { skip: 0, isArchive: 'true' });
        return { payload: N.normalizeAnnouncements(raw), raw };
      },
      literature: async () => {
        const raw = await client.get('/api/Literature/StudentLiterature');
        return { payload: N.normalizeLiterature(raw), raw };
      },
      activities: async () => {
        const raw = await client.get('/api/GroupCourse/MyExtracurricularActivities');
        return { payload: N.normalizeActivities(raw), raw };
      },
      events: async () => {
        needIds(schoolId, schoolYearId);
        const startDt = new Date(Date.now() - 14 * 86400000);
        const endDt = new Date(Date.now() + 45 * 86400000);
        const raw = await client.post('/api/Event/GetEventsInRange', {
          schoolId, schoolYearId, startDate: isoZ(startDt), endDate: isoZ(endDt),
        });
        return { payload: N.normalizeEvents(raw), raw };
      },
      conversations: async () => {
        const raw = await client.get('/api/messages/conversations', { skip: 0, take: 50 });
        return { payload: N.normalizeConversations(raw), raw };
      },
      unread_messages: async () => {
        const raw = await client.get('/api/messages/unreadMessages');
        return { payload: N.normalizeUnread(raw), raw };
      },
      notifications_count: async () => {
        const raw = await client.get('/api/Notification/GetNumberOfUnseenNotifications');
        return { payload: N.normalizeCount(raw), raw };
      },
      notifications: async () => {
        const raw = await client.get('/api/notification/notificationsOfType', { notificationTypeId: 1, cursor: 0, take: 30 });
        return { payload: N.normalizeNotifications(raw), raw };
      },
    };
  }
  _saveResults(orderedNames, results, prevMap, newMap) {
    const updated = [];
    const failed = [];
    for (const name of orderedNames) {
      const res = results[name];
      if (!res) continue;
      if (!res.ok) {
        failed.push({ resource: name, error: res.error || 'failed', kind: res.kind || 'app', relay: Boolean(res.relay) });
        if (res.kind === 'auth') this.authExpired = true;
        this.store.resourceSetError(name, res.error || 'failed');
        continue;
      }
      const prev = this.store.resourceGet(name);
      if (prev) prevMap[name] = prev.payload;
      this.store.resourceSave(name, res.payload, res.raw === undefined ? null : res.raw);
      newMap[name] = res.payload;
      updated.push(name);
      const meta = res.meta || {};
      if (name === 'absences_calendar' && meta.month_key) this.store.absenceMonthSave(meta.month_key, res.payload);
      if (name === 'schedule' && meta.week_start) this.store.scheduleWeekSave(meta.week_start, res.payload);
      this.authExpired = false;
    }
    return { updated, failed };
  }
  async _run(trigger) {
    const startedIso = nowIso();
    const t0 = Date.now();
    const runId = this.store.syncRunStart(trigger, startedIso);
    this.store.resourceDelete('grading_settings');
    const claims = this.claims();
    const prevMap = {}; const newMap = {};
    let allFailed = []; let allUpdated = []; const skippedSlow = [];
    const skipSlow = trigger === 'auto' || trigger === 'startup';

    let coreTasks = {};
    if (trigger !== 'message_sent') {
      coreTasks = this._fetchCoreTasks(claims);
      if (skipSlow && this._isFreshEnough('system_version', this.settings.slow_refresh_minutes)) {
        delete coreTasks.system_version;
        skippedSlow.push('system_version');
      }
    }
    const coreResults = await this._parallelFetch(coreTasks);
    const coreSaved = this._saveResults(CORE_RESOURCES, coreResults, prevMap, newMap);
    allUpdated = allUpdated.concat(coreSaved.updated);
    allFailed = allFailed.concat(coreSaved.failed);
    const headerNew = newMap.header;
    if (headerNew && typeof headerNew === 'object' && Array.isArray(headerNew.years)) this._rememberYears(headerNew.years);

    let authExpired = Object.values(coreResults).some((r) => r.kind === 'auth');
    const coreOk = Object.entries(coreResults).filter(([, r]) => r.ok).map(([n]) => n);
    const offlineStage1 = Object.keys(coreResults).length > 0 && !coreOk.length && Object.values(coreResults).every((r) => r.kind === 'offline');
    const authFailed = Object.values(coreResults).some((r) => r.kind === 'auth');
    const ctx = this._ctx(newMap.profile || null, newMap.header || null);

    if (!offlineStage1 && !authFailed) {
      let tasks = this._fetchSecondaryTasks(ctx);
      if (trigger === 'message_sent') {
        tasks = Object.fromEntries(Object.entries(tasks).filter(([k]) => LIGHT_RESOURCES.has(k)));
      } else if (skipSlow) {
        for (const name of Object.keys(tasks)) {
          if (SLOW_RESOURCES.has(name) && this._isFreshEnough(name, this.settings.slow_refresh_minutes)) {
            delete tasks[name];
            skippedSlow.push(name);
          }
        }
      }
      const secResults = await this._parallelFetch(tasks);
      if (Object.values(secResults).some((r) => r.kind === 'auth')) authExpired = true;
      const secSaved = this._saveResults(SECONDARY_RESOURCES, secResults, prevMap, newMap);
      allUpdated = allUpdated.concat(secSaved.updated);
      allFailed = allFailed.concat(secSaved.failed);
    }

    const hadBaseline = this.store.metaGet('sync.has_synced') === '1';
    let changes = [];
    if (hadBaseline && Object.keys(prevMap).length && Object.keys(newMap).length) {
      changes = detectChanges(prevMap, newMap, ctx);
      this.store.changesAddMany(changes);
    }
    if (Object.keys(newMap).length) this.store.metaSet('sync.has_synced', '1');
    if (newMap.header && newMap.grades) this.store.metaSet('cache.schema', '2');

    const offline = allFailed.length > 0 && allFailed.every((f) => f.kind === 'offline') && !allUpdated.length;
    let status = 'ok';
    if (authExpired) status = 'auth_expired';
    else if (!allUpdated.length && offline) status = 'offline';
    else if (!allUpdated.length && allFailed.length) status = 'error';
    else if (allFailed.length) status = 'partial';

    const finishedIso = nowIso();
    const durationMs = Date.now() - t0;
    const summary = {
      ok: status === 'ok' || status === 'partial',
      status, trigger, started_at: startedIso, finished_at: finishedIso, duration_ms: durationMs,
      updated: allUpdated, updatedCount: allUpdated.length,
      failed: allFailed, failedCount: allFailed.length,
      changes_count: changes.length, changes: changes.slice(0, 10),
      offline: status === 'offline' || (status === 'partial' && offline),
      relay_unreachable: false, skipped_slow: skippedSlow,
      auth_expired: status === 'auth_expired',
      message: this._summaryMessage(status, allFailed),
    };
    if (status === 'auth_expired') this.authExpired = true;
    else if (allUpdated.length) this.authExpired = false;
    this.store.syncRunFinish(runId, status, summary, finishedIso);
    this._lastResult = summary;
    Object.assign(this._job, {
      running: false, stage: 'done', finished_at: finishedIso, updated: allUpdated, failed: allFailed, result: summary,
    });
    try { this.archiveSnapshot(); } catch (e) { /* ignore */ }
    return summary;
  }
  _summaryMessage(status, failed) {
    if (status === 'ok') return 'Synced with Edukom.';
    if (status === 'offline') return 'Edukom is unreachable, showing cached data.';
    if (status === 'auth_expired') return 'Session expired. Sign in on Edukom again.';
    if (status === 'partial') return `Synced with ${failed.length} endpoint(s) failing; cached data kept.`;
    return 'Sync failed.';
  }

  // Threads and messages
  async refreshThread(conversationId, { allowCache = true } = {}) {
    const cached = this.store.threadGet(String(conversationId));
    if (!hasAuth(this.session)) {
      if (cached && allowCache) return { messages: cached.payload, fetched_at: cached.fetched_at, cached: true, offline: true, error: 'Not connected to Edukom.' };
      throw new AuthExpiredError('Not connected to Edukom.');
    }
    try {
      const raw = await this.client.get('/api/messages/conversation', { conversationId, skip: 0, take: 100 });
      const ctx = this._currentCtx();
      const messages = N.normalizeThread(raw, ctx.userId);
      const fetched = this.store.threadSave(String(conversationId), messages);
      this.authExpired = false;
      return { messages, fetched_at: fetched, fetchedAt: fetched, cached: false, offline: false };
    } catch (e) {
      if (cached && allowCache) {
        return {
          messages: cached.payload, fetched_at: cached.fetched_at, fetchedAt: cached.fetched_at,
          cached: true, offline: e instanceof OfflineError || Boolean(e.offline), error: e.message || String(e),
        };
      }
      this._noteError(e);
      throw e;
    }
  }
  _noteError(e) {
    if (e instanceof AuthExpiredError || (e && e.authExpired)) this.authExpired = true;
  }
  async sendMessage(conversationId, content) {
    const text = String(content || '').trim();
    if (!text) throw new EdukomError('Message is empty.', 400, 'empty_message');
    if (text.length > 4000) throw new EdukomError('Message is too long.', 400, 'too_long');
    if (!hasAuth(this.session)) throw new AuthExpiredError('Not connected to Edukom.');
    const ctx = this._currentCtx();
    let conv = conversationId;
    if (/^-?\d+$/.test(String(conversationId))) conv = parseInt(String(conversationId), 10);
    const d = new Date();
    const sentAt = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
    const payload = {
      messageType: 1, content: text, sender: ctx.fullName || '', canManipuate: true, sentAt,
      queryProblemId: conv, conversationId: conv, fileName: '', senderUserId: ctx.userId || '',
    };
    try {
      await this.client.post('/api/messages/send', payload, { timeout: 20 });
    } catch (e) { this._noteError(e); throw e; }
    const result = { ok: true, sentAt };
    try { Object.assign(result, await this.refreshThread(conversationId)); } catch (e) { /* ignore */ }
    this.start('message_sent');
    return result;
  }
  async markNotificationSeen(nid) {
    if (!hasAuth(this.session)) throw new AuthExpiredError('Not connected to Edukom.');
    try {
      await this.client.post('/api/notification/MarkAsSeen', [nid], { timeout: 15 });
    } catch (e) { this._noteError(e); throw e; }
    const row = this.store.resourceGet('notifications');
    if (row && row.payload && typeof row.payload === 'object') {
      const data = row.payload;
      let changed = false;
      for (const item of data.items || []) {
        if (String(item.id) === String(nid) && !item.isSeen) { item.isSeen = true; changed = true; }
      }
      if (changed) {
        this.store.resourceSave('notifications', data, row.raw, row.fetched_at);
        const cnt = this.store.resourceGet('notifications_count');
        if (cnt && typeof cnt.payload === 'number') this.store.resourceSave('notifications_count', Math.max(0, cnt.payload - 1));
      }
    }
    return { ok: true };
  }
  markChangesSeen(ids = null) {
    return { ok: true, marked: this.store.changesMarkSeen(ids) };
  }

  // Schedule and absences
  async getScheduleWeek(dayStr, preferLive = true) {
    let d;
    try {
      const s = String(dayStr || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('bad');
      const [y, m, dd] = s.split('-').map(Number);
      d = new Date(y, m - 1, dd);
    } catch (e) { d = new Date(); }
    const monday = N.mondayOf(d);
    const key = N.dateLocalStr(monday);
    const cached = this.store.scheduleWeekGet(key);
    if (cached && !preferLive) return { week: cached.payload, fetched_at: cached.fetched_at, cached: true, offline: false };
    if (!hasAuth(this.session)) {
      if (cached) return { week: cached.payload, fetched_at: cached.fetched_at, cached: true, offline: true };
      return { week: N.normalizeScheduleWeek([], monday), fetched_at: null, cached: false, offline: true, error: 'Not connected' };
    }
    try {
      const startDt = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), 0, 0, 0);
      const raw = await this.client.get('/api/GroupCourseSchedule/GroupOrTeacherSchedule', {
        startDate: isoZ(startDt), groupId: '', teacherId: '',
      });
      const week = N.normalizeScheduleWeek(raw, monday);
      const fetched = this.store.scheduleWeekSave(key, week);
      if (key === N.dateLocalStr(N.mondayOf(new Date()))) this.store.resourceSave('schedule', week, raw, fetched);
      return { week, fetched_at: fetched, cached: false, offline: false };
    } catch (e) {
      this._noteError(e);
      if (cached) return { week: cached.payload, fetched_at: cached.fetched_at, cached: true, offline: e instanceof OfflineError || Boolean(e.offline), error: e.message };
      return { week: N.normalizeScheduleWeek([], monday), fetched_at: null, cached: false, offline: e instanceof OfflineError || Boolean(e.offline), error: e.message };
    }
  }
  async getAbsenceMonth(year, month, preferLive = true) {
    const mb = monthBounds(year, month);
    const key = monthKey(year, month);
    const cached = this.store.absenceMonthGet(key);
    if (cached && !preferLive) return { month: key, items: cached.payload, fetched_at: cached.fetched_at, cached: true };
    const ctx = this._currentCtx();
    if (!hasAuth(this.session) || !ctx.registerBookId || !ctx.schoolYearId) {
      if (cached) return { month: key, items: cached.payload, fetched_at: cached.fetched_at, cached: true, offline: true };
      return { month: key, items: [], fetched_at: null, cached: false, offline: true, error: 'Not connected' };
    }
    try {
      const raw = await this.client.post('/api/StudentAbsence/GetStudentAbsenceForGroupCourse', {
        studentRegisterBookId: ctx.registerBookId, schoolYearId: ctx.schoolYearId,
        dateFrom: `${mb.startStr}T00:00:00`, dateTo: `${mb.endStr}T23:59:59`,
      });
      const items = N.normalizeAbsenceCalendar(raw);
      const fetched = this.store.absenceMonthSave(key, items);
      const today = new Date();
      if (key === monthKey(today.getFullYear(), today.getMonth() + 1)) this.store.resourceSave('absences_calendar', items, raw, fetched);
      return { month: key, items, fetched_at: fetched, cached: false, offline: false };
    } catch (e) {
      this._noteError(e);
      if (cached) return { month: key, items: cached.payload, fetched_at: cached.fetched_at, cached: true, offline: e instanceof OfflineError || Boolean(e.offline), error: e.message };
      return { month: key, items: [], fetched_at: null, cached: false, offline: e instanceof OfflineError || Boolean(e.offline), error: e.message };
    }
  }
  async getEventsRange(startStr, endStr) {
    const today = new Date();
    const parseDay = (s, fallback) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
      if (!m) return fallback;
      return new Date(+m[1], +m[2] - 1, +m[3]);
    };
    let start = parseDay(startStr, new Date(today.getFullYear(), today.getMonth(), today.getDate() - 14));
    let end = parseDay(endStr, new Date(today.getFullYear(), today.getMonth(), today.getDate() + 45));
    if (end < start) [start, end] = [end, start];
    const cachedRow = this.store.resourceGet('events');
    const cachedItems = cachedRow && Array.isArray(cachedRow.payload) ? cachedRow.payload : [];
    const ctx = this._currentCtx();
    if (!hasAuth(this.session) || !ctx.schoolId || !ctx.schoolYearId) {
      return { events: cachedItems, cached: true, offline: true, fetched_at: cachedRow ? cachedRow.fetched_at : null };
    }
    try {
      const raw = await this.client.post('/api/Event/GetEventsInRange', {
        schoolId: ctx.schoolId, schoolYearId: ctx.schoolYearId,
        startDate: `${N.dateLocalStr(start)}T00:00:00`, endDate: `${N.dateLocalStr(end)}T23:59:59`,
      });
      const fresh = N.normalizeEvents(raw);
      const mergedMap = new Map();
      for (const ev of [...cachedItems, ...fresh]) {
        if (!ev || typeof ev !== 'object') continue;
        mergedMap.set(JSON.stringify([ev.name, ev.start, ev.end]), ev);
      }
      const merged = [...mergedMap.values()].sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')) || String(a.name || '').localeCompare(String(b.name || '')));
      const fetched = this.store.resourceSave('events', merged, raw);
      return { events: merged, cached: false, offline: false, fetched_at: fetched, rangeEvents: fresh };
    } catch (e) {
      this._noteError(e);
      return { events: cachedItems, cached: true, offline: e instanceof OfflineError || Boolean(e.offline), fetched_at: cachedRow ? cachedRow.fetched_at : null, error: e.message };
    }
  }
  async getMoreAnnouncements(archive, skip) {
    const resource = archive ? 'announcements_archive' : 'announcements_active';
    const cachedRow = this.store.resourceGet(resource);
    const cached = cachedRow && cachedRow.payload && typeof cachedRow.payload === 'object' ? cachedRow.payload : { items: [], moreData: false };
    if (!hasAuth(this.session)) return { announcements: cached, cached: true, offline: true };
    try {
      const raw = await this.client.get('/api/Annoucement/GetAnnoucements', { skip: Math.max(0, parseInt(skip, 10) || 0), isArchive: archive ? 'true' : 'false' });
      const fresh = N.normalizeAnnouncements(raw);
      const seen = new Set((cached.items || []).filter((i) => i && typeof i === 'object').map((i) => String(i.id)));
      const mergedItems = [...(cached.items || [])];
      for (const item of fresh.items || []) {
        if (!seen.has(String(item.id))) { mergedItems.push(item); seen.add(String(item.id)); }
      }
      mergedItems.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      const merged = { items: mergedItems, moreData: Boolean(fresh.moreData) };
      const fetched = this.store.resourceSave(resource, merged, raw);
      return { announcements: merged, cached: false, offline: false, fetched_at: fetched };
    } catch (e) {
      this._noteError(e);
      return { announcements: cached, cached: true, offline: e instanceof OfflineError || Boolean(e.offline), error: e.message };
    }
  }

  // Help desk
  _helpCache(key) {
    const raw = this.store.metaGet(key);
    if (!raw) return null;
    try { const v = typeof raw === 'string' ? JSON.parse(raw) : raw; return v && typeof v === 'object' ? v : null; } catch (e) { return null; }
  }
  _helpCacheSet(key, value) { this.store.metaSet(key, JSON.stringify(value)); }
  _helpFallback(cached, listKey, offline, error = null) {
    const out = { [listKey]: cached ? cached[listKey] : undefined, fetched_at: cached ? cached.fetched_at : null, cached: Boolean(cached), offline: Boolean(offline) };
    if (out[listKey] === undefined || out[listKey] === null) out[listKey] = (listKey === 'items' || listKey === 'messages') ? [] : null;
    if (error) out.error = error;
    return out;
  }
  async getHelpFaq(preferLive = true) {
    const cached = this._helpCache('help.faq');
    if (!preferLive && cached) return this._helpFallback(cached, 'items', false);
    if (!hasAuth(this.session)) return this._helpFallback(cached, 'items', true, 'Not connected to Edukom.');
    try {
      const raw = await this.client.get('/api/questionAnswer/questions');
      const items = N.normalizeHelpFaq(raw);
      const fetched = nowIso();
      this._helpCacheSet('help.faq', { items, fetched_at: fetched });
      return { items, fetched_at: fetched, cached: false, offline: false };
    } catch (e) {
      this._noteError(e);
      return this._helpFallback(cached, 'items', e instanceof OfflineError || Boolean(e.offline), e.message || String(e));
    }
  }
  async getHelpProblems(skip = 0, status = 0, preferLive = true) {
    skip = Math.max(0, parseInt(skip, 10) || 0);
    status = parseInt(status, 10) || 0;
    const key = `help.problems.${skip}.${status}`;
    const cached = this._helpCache(key);
    if (!preferLive && cached) return this._helpFallback(cached, 'items', false);
    if (!hasAuth(this.session)) return this._helpFallback(cached, 'items', true, 'Not connected to Edukom.');
    try {
      const raw = await this.client.get(`/api/queryProblem/list/${skip}/${status}`);
      const items = N.normalizeHelpProblems(raw);
      const fetched = nowIso();
      this._helpCacheSet(key, { items, fetched_at: fetched });
      return { items, fetched_at: fetched, cached: false, offline: false };
    } catch (e) {
      this._noteError(e);
      return this._helpFallback(cached, 'items', e instanceof OfflineError || Boolean(e.offline), e.message || String(e));
    }
  }
  async getHelpProblem(problemId, preferLive = true) {
    const pid = String(problemId || '').trim();
    if (!pid) return { problem: null, fetched_at: null, cached: false, offline: false, error: 'Missing problem id.' };
    const key = `help.problem.${pid}`;
    const cached = this._helpCache(key);
    if (!preferLive && cached) return this._helpFallback(cached, 'problem', false);
    if (!hasAuth(this.session)) return this._helpFallback(cached, 'problem', true, 'Not connected to Edukom.');
    try {
      let raw = await this.client.get(`/api/queryProblem/${pid}`);
      if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.data && typeof raw.data === 'object') raw = raw.data;
      const problem = N.normalizeHelpProblem(raw);
      if (problem && (problem.id === null || problem.id === undefined)) problem.id = pid;
      const fetched = nowIso();
      if (problem) this._helpCacheSet(key, { problem, fetched_at: fetched });
      return { problem: problem || null, fetched_at: fetched, cached: false, offline: false };
    } catch (e) {
      this._noteError(e);
      return this._helpFallback(cached, 'problem', e instanceof OfflineError || Boolean(e.offline), e.message || String(e));
    }
  }
  async getHelpProblemMessages(problemId, skip = 0, take = 20, preferLive = true) {
    const pid = String(problemId || '').trim();
    skip = Math.max(0, parseInt(skip, 10) || 0);
    take = Math.max(1, Math.min(parseInt(take, 10) || 20, 100));
    if (!pid) return { messages: [], fetched_at: null, cached: false, offline: false, error: 'Missing problem id.' };
    const key = `help.thread.${pid}`;
    const cached = this._helpCache(key);
    if (!preferLive && cached) return this._helpFallback(cached, 'messages', false);
    if (!hasAuth(this.session)) return this._helpFallback(cached, 'messages', true, 'Not connected to Edukom.');
    try {
      const raw = await this.client.get(`/api/queryProblem/${pid}/messages/${skip}/${take}`);
      const ctx = this._currentCtx();
      const messages = N.normalizeThread(raw, ctx.userId);
      const fetched = nowIso();
      if (skip === 0) this._helpCacheSet(key, { messages, fetched_at: fetched });
      return { messages, fetched_at: fetched, cached: false, offline: false };
    } catch (e) {
      this._noteError(e);
      return this._helpFallback(cached, 'messages', e instanceof OfflineError || Boolean(e.offline), e.message || String(e));
    }
  }
  _cleanHelpAttachments(raw) {
    if (!Array.isArray(raw) || !raw.length) return [];
    if (raw.length > 4) throw new EdukomError('At most 4 attachments are allowed.', 400, 'bad_request');
    const extMap = { pdf: 1, doc: 2, docx: 3, png: 4, jpg: 5, jpeg: 6, xls: 7, xlsx: 8 };
    const allowed = new Set(Object.values(extMap));
    const out = [];
    let total = 0;
    for (const item of raw) {
      if (!item || typeof item !== 'object') throw new EdukomError('Invalid attachment.', 400, 'bad_request');
      const name = String(item.name || '').trim().slice(0, 120);
      if (!name || /[\x00-\x1f]/.test(name)) throw new EdukomError('Invalid attachment name.', 400, 'bad_request');
      const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
      let contentType = parseInt(item.contentType, 10) || extMap[ext] || 0;
      if (!allowed.has(contentType)) contentType = extMap[ext] || 0;
      if (!contentType) throw new EdukomError('Unsupported attachment type.', 400, 'bad_request');
      let b64 = String(item.attachmentBase64 || '').replace(/\s+/g, '');
      if (b64.startsWith('data:') && b64.includes(',')) b64 = b64.split(',').slice(1).join(',');
      if (!b64 || b64.length > 9000000) throw new EdukomError('Attachment is too large (max 6 MB).', 400, 'bad_request');
      const decodedLen = validBase64(b64);
      if (decodedLen < 0) throw new EdukomError('Attachment is not valid base64.', 400, 'bad_request');
      total += decodedLen;
      if (total > 8000000) throw new EdukomError('Attachments are too large in total (max 8 MB).', 400, 'bad_request');
      out.push({ contentType, attachmentBase64: b64, name });
    }
    return out;
  }
  async createHelpProblem(payload) {
    const title = String(payload.title || '').trim();
    const context = String(payload.context || '').trim();
    if (!title) throw new EdukomError('Naslov upita je obavezan.', 400, 'bad_request');
    if (!context) throw new EdukomError('Opis upita je obavezan.', 400, 'bad_request');
    if (title.length > 200) throw new EdukomError('Naslov je predugačak (najviše 200 znakova).', 400, 'bad_request');
    if (context.length > 5000) throw new EdukomError('Opis je predugačak (najviše 5000 znakova).', 400, 'bad_request');
    let qtype = parseInt(payload.type || payload.queryProblemType || 1, 10) || 1;
    if (![1, 2, 3].includes(qtype)) qtype = 1;
    if (!hasAuth(this.session)) throw new AuthExpiredError('Not connected to Edukom.');
    const attachments = this._cleanHelpAttachments(payload.attachments);
    const body = { title, context, attachments, technician: '', queryProblemType: qtype };
    try {
      const resp = await this.client.post('/api/QueryProblem', body, { timeout: 45 });
      let pid = resp;
      if (resp && typeof resp === 'object') {
        pid = N.ciGet(resp, 'queryProblemId', 'id');
        if (pid === null || pid === undefined) {
          const data = N.ciGet(resp, 'data');
          if (data && typeof data === 'object') pid = data.queryProblemId || data.id;
          else if (data !== null && data !== undefined) pid = data;
        }
      }
      if (pid === null || pid === undefined || pid === '') throw new EdukomError('Edukom did not return the new ticket id.', 502, 'upstream_error');
      if (/^\d+$/.test(String(pid))) pid = parseInt(String(pid), 10);
      for (const st of [0, 1, 2, 3]) this.store.metaDelete(`help.problems.0.${st}`);
      return { ok: true, id: pid, createdAt: nowIso() };
    } catch (e) { this._noteError(e); throw e; }
  }
  async replyHelpProblem(problemId, content) {
    const text = String(content || '').trim();
    if (!text) throw new EdukomError('Reply is empty.', 400, 'empty_message');
    if (text.length > 4000) throw new EdukomError('Reply is too long.', 400, 'too_long');
    if (!hasAuth(this.session)) throw new AuthExpiredError('Not connected to Edukom.');
    const ctx = this._currentCtx();
    let pid = problemId;
    if (/^\d+$/.test(String(pid))) pid = parseInt(String(pid), 10);
    const d = new Date();
    const sentAt = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
    const body = {
      messageType: 1, content: text, sender: ctx.fullName || '', canManipuate: true, sentAt,
      conversationId: pid, queryProblemId: pid, fileName: '', senderUserId: ctx.userId || '',
    };
    try {
      await this.client.hubHelpdeskSend(body);
      return { ok: true, sentAt, message: { content: text, sender: body.sender, sentAt, mine: true, messageType: 1 } };
    } catch (e) { this._noteError(e); throw e; }
  }

  // Grades comparison
  _gradesSummary(g) {
    if (!g || typeof g !== 'object') return null;
    const subjects = {}; let total = 0;
    for (const course of g.courses || []) {
      if (!course || typeof course !== 'object') continue;
      const name = String(course.name || '');
      let final = course.finalGrade;
      if (final === null || final === undefined) final = course.roundedGrade;
      if (name) subjects[name] = final;
      total += parseInt(course.gradeCount || (course.grades || []).length, 10) || 0;
    }
    return {
      overallAverage: g.overallAverage, overallRounded: g.overallRounded,
      roundedSum: g.roundedSum, roundedCount: g.roundedCount,
      courseCount: g.courseCount || Object.keys(subjects).length,
      totalGrades: g.totalGrades || total, subjects,
    };
  }
  gradesCompare() {
    const yearsOut = [];
    const { yearId: curId, name: curName } = this.currentYear();
    const row = this.store.resourceGet('grades');
    const curGrades = row && row.payload && typeof row.payload === 'object' ? row.payload : null;
    const curSummary = this._gradesSummary(curGrades);
    if (curSummary) yearsOut.push({ yearId: String(curId || ''), name: curName || String(curId || ''), current: true, ...curSummary });
    const seen = new Set(curId ? [String(curId)] : []);
    for (const snap of this.store.yearSnapshots()) {
      const yid = String(snap.year_id || '');
      if (!yid || seen.has(yid)) continue;
      seen.add(yid);
      const summary = this._gradesSummary(snap.grades);
      if (!summary) continue;
      let name = String(snap.name || '');
      if (!name) {
        for (const y of this._yearCatalog()) if (y && String(y.id) === yid && y.name) { name = String(y.name); break; }
      }
      yearsOut.push({ yearId: yid, name: name || yid, current: false, ...summary });
    }
    yearsOut.sort((a, b) => (a.current ? 0 : 1) - (b.current ? 0 : 1) || (parseInt(b.yearId, 10) || 0) - (parseInt(a.yearId, 10) || 0));
    return { years: yearsOut };
  }

  // School-year switch
  async switchYear(targetRaw) {
    const target = parseInt(targetRaw, 10);
    if (!Number.isFinite(target)) throw new EdukomError('yearId is required.', 400, 'bad_request');
    if (!hasAuth(this.session)) throw new AuthExpiredError('Not connected to Edukom.');
    if (this._running) {
      await this.waitIdle(45000);
      if (this._running) throw new EdukomError('A sync is still running. Try again in a moment.', 409, 'sync_running');
    }
    const claims = this.claims();
    if (String(claims.selectedSchoolYearId) === String(target)) {
      return { ok: true, already: true, yearId: target, restored: false, syncStarted: false };
    }
    const headerRow = this.store.resourceGet('header');
    const header = headerRow && headerRow.payload && typeof headerRow.payload === 'object' ? headerRow.payload : {};
    const years = [...(header.years || []), ...this._yearCatalog()];
    const yearInfo = years.find((y) => y && typeof y === 'object' && String(y.id) === String(target));
    if (!yearInfo) throw new EdukomError('That school year is not available for this account.', 400, 'unknown_year');
    const schoolId = parseInt(claims.selectedSchoolId || header.schoolId, 10);
    const registerId = parseInt(claims.selectedStudentRegisterBookId || header.registerBookId, 10);
    if (!Number.isFinite(schoolId) || !Number.isFinite(registerId)) throw new EdukomError('School context is missing from the Edukom session.', 400, 'missing_context');
    this.archiveSnapshot();
    try {
      await this.session.switchYear(target, schoolId, registerId);
    } catch (e) {
      if (e instanceof AuthExpiredError || (e && e.authExpired)) throw e;
      if (e instanceof OfflineError || (e && e.offline)) throw e;
      throw new EdukomError(e && e.message || 'Could not switch the school year.', 502, 'year_switch_failed');
    }
    const newYear = this.session.claims().selectedSchoolYearId;
    if (String(newYear) !== String(target)) throw new EdukomError('Edukom did not switch the school year.', 502, 'year_switch_failed');
    this.store.resetCache(false);
    let restored = false;
    const snap = this.store.yearSnapshotGet(String(target));
    if (snap && snap.snapshot && typeof snap.snapshot === 'object') {
      try { this.store.importCache(snap.snapshot, true); restored = true; } catch (e) { restored = false; }
    }
    if (!restored) this.store.metaDelete('sync.has_synced');
    const started = this.start('year_switch');
    this.authExpired = false;
    return { ok: true, yearId: target, name: yearInfo.name || '', restored, syncStarted: Boolean(started) };
  }

  async clearCache() {
    this.store.resetCache(true);
    await this.store.mediaClear();
    this._lastResult = null;
    return { ok: true };
  }

  // State snapshot
  buildState() {
    const resources = this.store.resourcesAll();
    const payload = (name, def) => (resources[name] && resources[name].payload !== null && resources[name].payload !== undefined) ? resources[name].payload : def;
    const profile = payload('profile', {});
    const header = payload('header', {});
    const userSettings = payload('settings', {});
    const grades = repairGrades(payload('grades', defaultGrades()));
    const absences = payload('absences_stats', defaultAbsences());
    let conversations = payload('conversations', []);
    let unread = payload('unread_messages', []);
    if (Array.isArray(conversations)) conversations = conversations.map((c) => (c && typeof c === 'object' ? { ...c } : c));
    if (Array.isArray(unread)) unread = unread.map((u) => (u && typeof u === 'object' ? { ...u } : u));
    const readMarkers = this.store.metaPrefix('read.');
    const stillUnread = {};
    if (Array.isArray(conversations)) {
      for (const c of conversations) {
        if (!c || typeof c !== 'object') continue;
        const cid = String(c.conversationId);
        const marker = readMarkers[`read.${cid}`];
        const lm = c.lastMessage && typeof c.lastMessage === 'object' ? c.lastMessage : {};
        const lastAt = String(lm.sentAt || '');
        const isRead = Boolean(marker) && (!lastAt || lastAt <= marker);
        if (isRead) c.unread = false;
        stillUnread[cid] = Boolean(c.unread);
      }
    }
    if (Array.isArray(unread)) unread = unread.filter((u) => u && typeof u === 'object' && (stillUnread[String(u.conversationId)] === undefined ? true : stillUnread[String(u.conversationId)]));
    let unreadTotal = 0;
    for (const u of unread || []) if (u && typeof u === 'object') unreadTotal += parseInt(u.count || 0, 10) || 0;
    if (!unreadTotal && Array.isArray(conversations)) unreadTotal = conversations.filter((c) => c && typeof c === 'object' && c.unread).length;
    const today = new Date();
    const monday = N.mondayOf(today);
    const defaultSchedule = {
      weekStart: N.dateLocalStr(monday), weekEnd: N.dateLocalStr(N.addDays(monday, 5)),
      days: [], items: [], hasData: false,
    };
    const events = payload('events', []);
    const data = {
      profile, header, settings: userSettings, grades,
      studentCard: payload('student_card', null),
      gradesRecent: payload('grades_recent', []),
      absences,
      absencesRecent: payload('absences_recent', []),
      absenceCalendar: payload('absences_calendar', []),
      schedule: payload('schedule', defaultSchedule),
      scheduleToday: payload('schedule_today', []),
      exams: payload('exams', []),
      assessmentsDashboard: payload('assessments_dashboard', []),
      announcements: {
        active: payload('announcements_active', { items: [], moreData: false }),
        archive: payload('announcements_archive', { items: [], moreData: false }),
      },
      literature: payload('literature', []),
      activities: payload('activities', []),
      events: Array.isArray(events) ? events : [],
      messages: {
        conversations: Array.isArray(conversations) ? conversations : [],
        unread: Array.isArray(unread) ? unread : [],
        unreadTotal,
      },
      notifications: {
        count: parseInt(payload('notifications_count', 0), 10) || 0,
        items: (payload('notifications', { items: [] }) || {}).items || [],
      },
      system: payload('system_version', {}),
      gradingSettings: payload('grading_settings', {}),
    };
    const auth = this.authStatus();
    const lastSync = this.store.syncLast();
    const job = this.jobStatus();
    const changesItems = this.store.changesList(40);
    const unseenChanges = changesItems.filter((c) => !c.seen);
    const resMeta = {};
    for (const [name, row] of Object.entries(resources)) resMeta[name] = { fetched_at: row.fetched_at, error: row.last_error, error_at: row.error_at };
    const hasData = Object.values(resources).some((row) => row.payload !== null && row.payload !== undefined && row.payload !== '' && !(Array.isArray(row.payload) && !row.payload.length) && !(typeof row.payload === 'object' && !Array.isArray(row.payload) && !Object.keys(row.payload).length));
    const claims = this.claims();
    const yearsById = {};
    for (const y of Array.isArray(header.years) ? header.years : []) if (y && typeof y === 'object' && y.id !== null && y.id !== undefined) yearsById[String(y.id)] = { ...y };
    for (const y of this._yearCatalog()) {
      if (!y || typeof y !== 'object' || y.id === null || y.id === undefined) continue;
      const merged = { ...(yearsById[String(y.id)] || {}) };
      for (const [k, v] of Object.entries(y)) {
        if ((v === null || v === undefined || v === '' || v === '?') && k in merged) continue;
        merged[k] = v;
      }
      yearsById[String(y.id)] = merged;
    }
    const yearsList = Object.values(yearsById).sort((a, b) => (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0));
    const curIdRaw = claims.selectedSchoolYearId || (header && header.yearId);
    const curId = curIdRaw !== null && curIdRaw !== undefined && curIdRaw !== '' && /^\d+$/.test(String(curIdRaw)) ? parseInt(String(curIdRaw), 10) : curIdRaw;
    const curMeta = yearsById[String(curId)] || {};
    let curName = '';
    if (header && String(header.yearId) === String(curId)) curName = String(header.yearName || '');
    if (!curName) curName = String(curMeta.name || '');
    const isArchived = Boolean(curMeta.isLocked) || curMeta.isActivated === false;
    const currentYear = {
      id: curId, name: curName, isArchived,
      isActivated: curMeta.isActivated === undefined ? !isArchived : Boolean(curMeta.isActivated),
      isLocked: Boolean(curMeta.isLocked),
    };
    let nextSyncAt = null;
    if (lastSync && lastSync.finished_at) {
      const t = Date.parse(lastSync.finished_at);
      if (Number.isFinite(t)) nextSyncAt = new Date(t + this.settings.sync_interval_minutes * 60000).toISOString();
    }
    const stats = this.store.stats();
    return {
      version: 'ext-0.4.2', generatedAt: nowIso(), config: this.publicConfig(), auth,
      authenticated: auth.authenticated, hasData, profile, header, claims: auth.claims,
      years: yearsList, currentYear, data, resources: resMeta, lastSync, sync: job,
      nextSyncAt,
      changes: { items: changesItems, unseen: unseenChanges, unseenCount: unseenChanges.length },
      meta: { cache: stats, scheduleWeeks: this.store.scheduleWeekCount(), serverTime: nowIso() },
    };
  }
}

export function hasAuth(session) {
  try {
    const t = session.tokens || {};
    return Boolean(t.access || t.refresh);
  } catch (e) { return false; }
}
