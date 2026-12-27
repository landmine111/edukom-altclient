// Formatting, date, avatar and script helpers shared by all views.
import { t, getLang, locale } from './i18n.js';

// Public path prefix injected by the server into index.html ("" at the site root,
// e.g. "/kompas" when served behind https://host/kompas/). Every root-absolute
// app URL (API, media, icons, service worker) must go through appUrl().
export const BASE = (typeof window !== 'undefined' && typeof window.KOMPAS_BASE === 'string')
  ? window.KOMPAS_BASE.replace(/\/+$/, '')
  : '';

export function appUrl(path) {
  const p = String(path || '');
  if (!p.startsWith('/')) return p;
  return BASE + p;
}

export function esc(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function parseDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const s = String(value);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  let d = new Date(s);
  if (isNaN(d.getTime())) {
    // "2026-12-23 09:00:00.0000000" -> trim fraction
    d = new Date(s.replace(' ', 'T').replace(/\.(\d{3})\d+/, '.$1'));
  }
  return isNaN(d.getTime()) ? null : d;
}

export function localDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(d, n) {
  const x = new Date(d.getTime());
  x.setDate(x.getDate() + n);
  return x;
}

export function mondayOf(value) {
  const d = value instanceof Date ? new Date(value.getTime()) : parseDate(value) || new Date();
  d.setHours(0, 0, 0, 0);
  const wd = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - wd);
  return d;
}

export function startOfDay(d = new Date()) {
  const x = new Date(d.getTime());
  x.setHours(0, 0, 0, 0);
  return x;
}

export function endOfDay(d = new Date()) {
  const x = new Date(d.getTime());
  x.setHours(23, 59, 59, 999);
  return x;
}

export function sameDay(a, b) {
  return localDateStr(parseDate(a) || new Date()) === localDateStr(parseDate(b) || new Date());
}

export function fmtDate(value, style = 'medium') {
  const d = parseDate(value);
  if (!d) return '';
  const loc = locale();
  if (style === 'short') {
    if (getLang() === 'sr') return new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
    return new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
  }
  if (style === 'day') return new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long' }).format(d);
  if (style === 'month') return new Intl.DateTimeFormat(loc, { month: 'short' }).format(d);
  if (style === 'weekday') return new Intl.DateTimeFormat(loc, { weekday: 'short' }).format(d);
  if (style === 'weekday-long') return new Intl.DateTimeFormat(loc, { weekday: 'long' }).format(d);
  if (style === 'long') return new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  if (style === 'datetime') return new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
  return new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

export function fmtWeekdayShort(dateStr) {
  const d = parseDate(dateStr);
  if (!d) return '';
  return new Intl.DateTimeFormat(locale(), { weekday: 'short' }).format(d).replace('.', '');
}

export function fmtTime(value) {
  const d = parseDate(value);
  if (!d) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fmtTimeRange(start, end) {
  const a = fmtTime(start);
  const b = fmtTime(end);
  return a && b ? `${a} – ${b}` : a || b || '';
}

export function monthLabel(year, month) {
  const d = new Date(year, month - 1, 1);
  const s = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fmtDuration(ms) {
  if (ms === null || ms === undefined || isNaN(ms)) return '';
  const mins = Math.round(ms / 60000);
  if (mins < 1) return t('common.just_now');
  if (mins < 60) return t('common.min_ago', { n: mins });
  const hours = Math.round(mins / 60);
  if (hours < 24) return t('common.hours_ago', { n: hours });
  return t('common.days_ago', { n: Math.round(hours / 24) });
}

export function relTime(value, now = new Date()) {
  const d = parseDate(value);
  if (!d) return '';
  const diffMs = d.getTime() - now.getTime();
  const abs = Math.abs(diffMs);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  if (abs < 45 * 1000) return t('common.just_now');
  if (abs < 60 * 60 * 1000) return rtf.format(Math.round(diffMs / 60000), 'minute');
  if (abs < 24 * 60 * 60 * 1000) return rtf.format(Math.round(diffMs / 3600000), 'hour');
  if (abs < 7 * 24 * 60 * 60 * 1000) return rtf.format(Math.round(diffMs / 86400000), 'day');
  return fmtDate(d, 'medium');
}

export function remainingShort(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m} min`;
  return `${s} s`;
}

export function daysUntil(dateValue, today = new Date()) {
  const d = parseDate(dateValue);
  if (!d) return null;
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const b = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((a - b) / 86400000);
}

export function examWhen(dateValue) {
  const n = daysUntil(dateValue);
  if (n === null) return '';
  if (n === 0) return t('exams.today');
  if (n === 1) return t('exams.tomorrow');
  if (n > 1) return t('exams.in_days', { n });
  return '';
}

export function fmtNum(v, digits = 2) {
  if (v === null || v === undefined || v === '' || isNaN(Number(v))) return '—';
  return new Intl.NumberFormat(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(v));
}

export function gradeClass(v) {
  return v && v >= 1 && v <= 5 ? `g-${v}` : 'g-0';
}

export function gradeWord(v) {
  const n = Number(v);
  if (n >= 1 && n <= 5) return t(`grades.${n}`);
  return '';
}

export function averageWord(avg) {
  if (avg === null || avg === undefined || isNaN(Number(avg))) return '';
  const rounded = clamp(Math.round(Number(avg)), 1, 5);
  return t(`grades.${rounded}`);
}

export function initials(name) {
  const parts = String(name || '?').replace(/^(Prof\.|Dr\.|Mr\.|Ms\.|Mrs\.)\s*/i, '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function hashString(s) {
  let h = 0;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function avatarClass(name) {
  return `av-${hashString(name) % 8}`;
}

export function mediaUrl(picture) {
  if (!picture) return '';
  const p = String(picture).trim();
  if (/^https?:\/\//i.test(p)) return p;
  if (p.startsWith('//')) return '';
  if (p.startsWith('/')) {
    if (typeof window !== 'undefined' && typeof window.KOMPAS_EXT_MEDIA_URL === 'function') return window.KOMPAS_EXT_MEDIA_URL(p, 'image');
    return appUrl(`/api/media?path=${encodeURIComponent(p)}`);
  }
  return '';
}

export function fileUrl(url) {
  if (!url) return '';
  const u = String(url).trim();
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('//')) return '';
  if (u.startsWith('/')) {
    if (typeof window !== 'undefined' && typeof window.KOMPAS_EXT_MEDIA_URL === 'function') return window.KOMPAS_EXT_MEDIA_URL(u, 'file');
    return appUrl(`/api/media?path=${encodeURIComponent(u)}`);
  }
  return '';
}

export function truncate(s, n = 120) {
  const str = String(s || '').replace(/\s+/g, ' ').trim();
  if (str.length <= n) return str;
  return str.slice(0, n - 1).trimEnd() + '…';
}

export function formatBytes(n) {
  if (!n) return '0 KB';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function roleLabel(role) {
  const r = String(role || '').toLowerCase();
  if (r === 'teacher') return t('messages.roles.teacher');
  if (r === 'student') return t('messages.roles.student');
  if (r === 'parent') return t('messages.roles.parent');
  return role ? String(role) : t('messages.roles.other');
}

export function resultWord(status) {
  return t(`settings.sync_status.${status || 'error'}`) || status || '';
}

// ---------------------------------------------------------------- script
const CYR = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'ђ': 'đ', 'е': 'e', 'ж': 'ž', 'з': 'z', 'и': 'i',
  'ј': 'j', 'к': 'k', 'л': 'l', 'љ': 'lj', 'м': 'm', 'н': 'n', 'њ': 'nj', 'о': 'o', 'п': 'p', 'р': 'r',
  'с': 's', 'т': 't', 'ћ': 'ć', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'c', 'ч': 'č', 'џ': 'dž', 'ш': 'š',
  'ѓ': 'gj', 'ќ': 'kj', 'ѕ': 'dz', 'ѐ': 'e', 'ѝ': 'i', 'й': 'j', 'ы': 'y', 'э': 'e', 'ъ': '', 'ь': '',
  'ѣ': 'e', 'ѳ': 'f', 'ѵ': 'i', 'і': 'i', 'ї': 'ji', 'є': 'je', 'ґ': 'g', 'ў': 'u', 'ђ': 'đ'
};

export function transliterateString(s) {
  return String(s).replace(/[\u0400-\u04FF]/g, (ch) => {
    const lower = ch.toLowerCase();
    const mapped = CYR[lower];
    if (mapped === undefined) return ch;
    if (mapped === '') return '';
    if (ch !== lower) return mapped.charAt(0).toUpperCase() + mapped.slice(1);
    return mapped;
  });
}

export function applyScript(root, latin) {
  if (!latin || !root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !/[\u0400-\u04FF]/.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
      const el = node.parentElement;
      if (!el) return NodeFilter.FILTER_REJECT;
      if (el.closest('script,style,textarea,input,select,code,pre,[data-no-translit],.no-translit')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (node.isConnected) node.nodeValue = transliterateString(node.nodeValue);
  }
  // Also transliterate common attributes (tooltips, placeholders).
  root.querySelectorAll('[title],[placeholder],[aria-label]').forEach((el) => {
    for (const attr of ['title', 'placeholder', 'aria-label']) {
      const val = el.getAttribute(attr);
      if (val && /[\u0400-\u04FF]/.test(val)) el.setAttribute(attr, transliterateString(val));
    }
  });
}

export function uid(prefix = 'u') {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function plural(n, one, many) {
  return n === 1 ? one : many;
}
