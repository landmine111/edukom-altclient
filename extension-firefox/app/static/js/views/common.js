// Shared view helpers and metadata for all pages.
import { t, locale } from '../i18n.js';
import { icon } from '../icons.js';
import * as U from '../util.js';

export const e = U.esc;

export const NAV_MAIN = [
  ['overview', 'home'], ['grades', 'grades'], ['schedule', 'schedule'], ['absences', 'absences'], ['exams', 'exams']
];
export const NAV_SCHOOL = [
  ['messages', 'messages'], ['announcements', 'announcements'], ['calendar', 'calendar'], ['literature', 'literature'], ['activities', 'activities'], ['helpdesk', 'help']
];
export const BOTTOM_NAV = [
  ['overview', 'home'], ['grades', 'grades'], ['schedule', 'schedule'], ['messages', 'messages']
];

export const RESOURCE_ORDER = [
  'profile', 'header', 'settings', 'grades', 'grades_recent', 'absences_stats', 'absences_recent', 'absences_calendar',
  'schedule', 'schedule_today', 'exams', 'assessments_dashboard', 'announcements_active', 'announcements_archive',
  'literature', 'activities', 'events', 'conversations', 'unread_messages', 'notifications', 'notifications_count',
  'system_version'
];

export const PAGE_META = {
  overview: { titleKey: 'nav.overview', icon: 'home' },
  grades: { titleKey: 'nav.grades', icon: 'grades' },
  schedule: { titleKey: 'nav.schedule', icon: 'schedule' },
  absences: { titleKey: 'nav.absences', icon: 'absences' },
  exams: { titleKey: 'nav.exams', icon: 'exams' },
  messages: { titleKey: 'nav.messages', icon: 'messages' },
  announcements: { titleKey: 'nav.announcements', icon: 'announcements' },
  literature: { titleKey: 'nav.literature', icon: 'literature' },
  activities: { titleKey: 'nav.activities', icon: 'activities' },
  calendar: { titleKey: 'nav.calendar', icon: 'calendar' },
  helpdesk: { titleKey: 'nav.helpdesk', icon: 'help' },
  settings: { titleKey: 'nav.settings', icon: 'settings' }
};

export function pageTitle(page) {
  const meta = PAGE_META[page];
  return meta ? t(meta.titleKey) : t('nav.overview');
}

export function pendingActive(p) {
  return !!p && ['starting', 'pending', 'awaiting_user', 'exchanging'].includes(p.status);
}

export function errText(code, fallback) {
  if (!code) return fallback || t('login.error_title');
  const known = t(`err.${code}`);
  if (known && known !== `err.${code}`) return known;
  return fallback || t('login.error_title');
}

export function avatar(name, picture, extraCls = '') {
  const url = U.mediaUrl(picture);
  const ini = U.initials(name);
  const cls = `avatar ${U.avatarClass(name)} ${extraCls}`.trim();
  return `<span class="${cls}">${url ? `<img src="${e(url)}" alt="" loading="lazy" data-avatar="1">` : ''}<span>${e(ini)}</span></span>`;
}

export function gradePill(label, value, extra = '') {
  return `<span class="grade-pill ${U.gradeClass(value)} ${extra}">${e(label || '—')}</span>`;
}

export function changeInfo(ch) {
  const d = ch.data || {};
  switch (ch.kind) {
    case 'grade':
      return { icon: 'grades', cls: 'c-indigo', title: t('chg.grade', { label: d.label || '' }), detail: d.course || ch.title || '' };
    case 'message':
      return { icon: 'messages', cls: 'c-coral', title: t('chg.message', { name: d.name || ch.title || '' }), detail: d.preview || ch.detail || '' };
    case 'absence':
      return { icon: 'absences', cls: 'c-amber', title: t('chg.absence'), detail: d.course ? `${d.course}${d.type ? ' · ' + d.type : ''}` : (ch.detail || '') };
    case 'exam':
      return { icon: 'exams', cls: 'c-violet', title: t('chg.exam'), detail: `${d.course || ch.title || ''}${d.type ? ' · ' + d.type : ''}` };
    case 'announcement':
      return { icon: 'announcements', cls: 'c-mint', title: t('chg.announcement'), detail: d.title || ch.title || '' };
    case 'literature':
      return { icon: 'literature', cls: 'c-blue', title: t('chg.literature'), detail: d.title || ch.title || '' };
    default:
      return { icon: 'bell', cls: 'c-indigo', title: ch.title || '', detail: ch.detail || '' };
  }
}

export function notifInfo(item) {
  const p = item.payload || {};
  switch (item.kind) {
    case 'grade':
      return { icon: 'grades', cls: 'c-indigo', text: t('notif.grade', { label: p.gradeValueName || p.grade || '', course: p.courseName || p.course || '' }) };
    case 'absence':
      return { icon: 'absences', cls: 'c-amber', text: t('notif.absence') };
    case 'behaviour':
      return { icon: 'eye', cls: 'c-violet', text: t('notif.behaviour') };
    case 'testAnnouncement':
      return { icon: 'exams', cls: 'c-coral', text: t('notif.exam', { course: p.courseName || p.course || '' }) };
    case 'announcement':
      return { icon: 'announcements', cls: 'c-mint', text: t('notif.announcement') };
    default:
      return { icon: 'bell', cls: 'c-blue', text: p.text || p.title || t('notif.other') };
  }
}

export function schoolContext(app) {
  const h = (app.state && app.state.header) || {};
  return {
    school: h.schoolName || '',
    classLabel: h.classLabel || '',
    profession: h.profession || '',
    year: h.yearName || '',
    role: h.role || 'Student'
  };
}

export function greetingKey(now = new Date()) {
  const h = now.getHours();
  if (h < 11) return 'overview.greeting.morning';
  if (h < 18) return 'overview.greeting.afternoon';
  return 'overview.greeting.evening';
}

export function sortByStart(items) {
  return [...items].sort((a, b) => String(a.start || a.startTime || '').localeCompare(String(b.start || b.startTime || '')) || (a.order || 0) - (b.order || 0));
}

export function todaySchedule(app) {
  const data = app.state.data || {};
  const now = new Date();
  const todayStr = U.localDateStr(now);
  const todayItems = (data.scheduleToday || []).filter((it) => (it.date || todayStr) === todayStr);
  if (todayItems.length) return sortByStart(todayItems);
  const weekItems = ((data.schedule && data.schedule.items) || []).filter((it) => it.date === todayStr);
  return sortByStart(weekItems);
}

export function minutesOfDay(iso) {
  const d = U.parseDate(iso);
  if (!d) return null;
  return d.getHours() * 60 + d.getMinutes();
}

export function shortDate(iso) {
  const d = U.parseDate(iso);
  if (!d) return '';
  return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(d);
}

export function shortWhen(iso) {
  const n = U.daysUntil(iso);
  if (n === null) return '';
  if (n === 0) return t('common.today').toLowerCase();
  if (n === 1) return t('common.tomorrow').toLowerCase();
  return shortDate(iso);
}

export function emptyState(iconName, title, sub = '', action = '') {
  return `<div class="empty">
    <div class="empty-icon">${icon(iconName)}</div>
    <div class="empty-title">${e(title)}</div>
    ${sub ? `<div class="empty-sub">${e(sub)}</div>` : ''}
    ${action || ''}
  </div>`;
}

export function sectionHead(title, actionLabel = '', route = '', iconName = '') {
  return `<div class="card-head">
    <h3 class="card-title">${e(title)}</h3>
    ${actionLabel && route ? `<button class="link-btn" data-route="${route}">${e(actionLabel)} ${icon('arrow-right', 'ic-sm')}</button>` : ''}
  </div>`;
}

export function segmentButtons(action, key, options, current) {
  return `<div class="segmented" role="group">${options.map(([value, label]) =>
    `<button type="button" class="seg ${value === current ? 'active' : ''}" data-action="${action}" data-key="${key}" data-value="${value}">${e(label)}</button>`
  ).join('')}</div>`;
}

export function studentName(app) {
  const p = (app.state.data && app.state.data.profile) || {};
  return p.firstName || (p.fullName || '').split(' ')[0] || p.fullName || '';
}

export function teacherLine(item) {
  return item.teacher || '';
}
