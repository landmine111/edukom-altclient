// Announcements, literature, activities, and calendar pages.
import { t, locale } from '../i18n.js';
import { icon } from '../icons.js';
import * as U from '../util.js';
import { e, emptyState, sectionHead, shortDate } from './common.js';

// Announcements
function attachmentsHtml(list) {
  if (!list || !list.length) return '';
  return `<div class="att-list">${list.map((a) => {
    const url = U.fileUrl(a.url || '');
    const label = `${icon('paperclip')} ${e(a.name || t('announcements.attachment'))}`;
    return url ? `<a class="att-chip" href="${e(url)}" target="_blank" rel="noopener">${label} ${icon('external', 'ic-xs')}</a>` : `<span class="att-chip">${label}</span>`;
  }).join('')}</div>`;
}

export function renderAnnouncements(app) {
  const data = app.state.data;
  const ann = data.announcements || { active: { items: [], moreData: false }, archive: { items: [], moreData: false } };
  const tab = app.ui.annTab === 'archive' ? 'archive' : 'active';
  const box = tab === 'archive' ? (ann.archive || { items: [], moreData: false }) : (ann.active || { items: [], moreData: false });
  const seen = new Set();
  const items = (box.items || []).filter((a) => { const k = String(a.id); if (seen.has(k)) return false; seen.add(k); return true; });
  const openId = app.ui.annOpen != null ? String(app.ui.annOpen) : null;
  const loadingMore = !!app.ui.annLoading;

  const list = items.length ? items.map((a) => {
    const open = openId === String(a.id);
    return `<article class="ann-card ${open ? 'open' : ''}">
      <button type="button" class="ann-head" data-action="ann-toggle" data-id="${e(a.id)}">
        <div class="ann-date"><b>${e(U.parseDate(a.createdAt)?.getDate() ?? '')}</b><span>${e(U.fmtDate(a.createdAt, 'month'))}</span></div>
        <div class="ann-main">
          <h3 class="ann-title">${e(a.title)}</h3>
          <div class="ann-sub">${[a.author, a.schoolName].filter(Boolean).map(e).join(' · ')}</div>
          ${!open ? `<p class="ann-snip">${e(U.truncate(a.contentText || '', 150))}</p>` : ''}
        </div>
        <span class="ann-chev">${icon(open ? 'chevron-up' : 'chevron-down')}</span>
      </button>
      ${open ? `<div class="ann-body">
        <div class="ann-content">${e(a.contentText || '')}</div>
        ${attachmentsHtml(a.attachments)}
        <button type="button" class="link-btn" data-action="ann-toggle" data-id="${e(a.id)}">${e(t('announcements.show_less'))} ${icon('chevron-up', 'ic-xs')}</button>
      </div>` : ''}
    </article>`;
  }).join('') : `<div class="card">${emptyState('announcements', tab === 'archive' ? t('announcements.archive_empty') : t('announcements.none'), tab === 'archive' ? '' : t('announcements.none_sub'))}</div>`;

  return `
  <div class="page-stack">
    <div class="page-head slim">
      <div>
        <div class="eyebrow">${icon('announcements')} ${e(t('announcements.title'))}</div>
        <h1 class="page-h">${e(t('announcements.title'))}</h1>
      </div>
      <div class="segmented">
        <button type="button" class="seg ${tab === 'active' ? 'active' : ''}" data-action="ann-tab" data-tab="active">${e(t('announcements.active'))}</button>
        <button type="button" class="seg ${tab === 'archive' ? 'active' : ''}" data-action="ann-tab" data-tab="archive">${e(t('announcements.archive'))}</button>
      </div>
    </div>
    <div class="ann-list">${list}</div>
    ${box.moreData ? `<div class="center"><button type="button" class="btn btn-soft" data-action="ann-more" ${loadingMore ? 'disabled' : ''}>${loadingMore ? `<span class="spinner"></span> ${e(t('announcements.loading'))}` : `${icon('plus')} ${e(t('announcements.load_more'))}`}</button></div>` : ''}
  </div>`;
}

// Literature
export function renderLiterature(app) {
  const items = app.state.data.literature || [];
  return `
  <div class="page-stack">
    <div class="page-head slim">
      <div>
        <div class="eyebrow">${icon('literature')} ${e(t('nav.literature'))}</div>
        <h1 class="page-h">${e(t('literature.title'))}</h1>
        <p class="page-sub">${e(t('literature.subtitle'))}</p>
      </div>
    </div>
    ${items.length ? `<div class="card lit-card"><div class="lit-list">${items.map((l, i) => {
      const url = U.fileUrl(l.link || '');
      return `<div class="lit-row">
        <span class="tile-ic tile-${['indigo', 'coral', 'mint', 'violet', 'amber', 'blue'][i % 6]}">${icon('book')}</span>
        <div class="lit-main">
          <div class="list-title">${e(l.title)}</div>
          <div class="lit-meta">
            ${l.course ? `<span class="chip chip-soft tiny">${e(l.course)}</span>` : ''}
            ${l.author ? `<span class="muted small">${e(l.author)}</span>` : ''}
            ${l.type ? `<span class="chip chip-ghost tiny">${e(l.type)}</span>` : ''}
          </div>
        </div>
        ${url ? `<a class="btn btn-soft btn-sm" href="${e(url)}" target="_blank" rel="noopener">${icon('download')} ${e(t('literature.open'))}</a>` : `<span class="chip chip-ghost">${e(t('common.open'))}</span>`}
      </div>`;
    }).join('')}</div></div>` : `<div class="card">${emptyState('literature', t('literature.none'), t('literature.none_sub'))}</div>`}
  </div>`;
}

// Activities
export function renderActivities(app) {
  const items = app.state.data.activities || [];
  const tiles = ['indigo', 'coral', 'mint', 'violet', 'amber', 'blue'];
  const icons = ['sparkle', 'edit', 'star', 'book', 'award', 'coffee'];
  return `
  <div class="page-stack">
    <div class="page-head slim">
      <div>
        <div class="eyebrow">${icon('activities')} ${e(t('nav.activities'))}</div>
        <h1 class="page-h">${e(t('activities.title'))}</h1>
        <p class="page-sub">${e(t('activities.subtitle'))}</p>
      </div>
    </div>
    ${items.length ? `<div class="act-grid">${items.map((a, i) => `
      <article class="card act-card">
        <div class="act-top">
          <span class="tile-ic tile-${tiles[i % tiles.length]}">${icon(icons[i % icons.length])}</span>
          ${a.type ? `<span class="chip chip-soft">${e(a.type)}</span>` : ''}
        </div>
        <h3 class="act-name">${e(a.name)}</h3>
        ${a.teacher ? `<div class="act-row">${icon('user')} <span>${e(t('activities.teacher'))}: <b>${e(a.teacher)}</b></span></div>` : ''}
        ${a.when ? `<div class="act-row">${icon('clock')} <span>${e(a.when)}</span></div>` : ''}
        ${a.where ? `<div class="act-row">${icon('map-pin')} <span>${e(a.where)}</span></div>` : ''}
      </article>`).join('')}</div>` : `<div class="card">${emptyState('activities', t('activities.none'), t('activities.none_sub'))}</div>`}
  </div>`;
}

// Calendar
function monthGrid(year, month) {
  const first = new Date(year, month - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;
  const out = [];
  const start = U.addDays(first, -offset);
  for (let i = 0; i < totalCells; i++) {
    const d = U.addDays(start, i);
    out.push({ date: U.localDateStr(d), day: d.getDate(), inMonth: d.getMonth() === month - 1, weekend: [0, 6].includes(d.getDay()) });
  }
  return out;
}

function eventsOnDay(events, dateStr) {
  return events.filter((ev) => {
    const s = ev.startDate || String(ev.start || '').slice(0, 10);
    const en = ev.endDate || String(ev.end || '').slice(0, 10) || s;
    return s && s <= dateStr && dateStr <= en;
  });
}

function mergedExams(data) {
  const map = new Map();
  for (const x of (data.exams || [])) map.set(`${x.course}|${x.type}|${x.date}`, x);
  for (const x of (data.assessmentsDashboard || [])) {
    const k = `${x.course}|${x.type}|${x.date}`;
    if (!map.has(k)) map.set(k, x);
  }
  return [...map.values()].filter((x) => x.date);
}

function chipClassForCategory(cat) {
  const c = Number(cat) || 8;
  return `cat-${c >= 1 && c <= 13 ? c : 8}`;
}

export function renderCalendar(app) {
  const data = app.state.data;
  const now = new Date();
  const todayStr = U.localDateStr(now);
  const year = app.ui.calYear || now.getFullYear();
  const month = app.ui.calMonth || (now.getMonth() + 1);
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const firstStr = `${key}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const lastStr = `${key}-${String(lastDay).padStart(2, '0')}`;
  const prev = month === 1 ? [year - 1, 12] : [year, month - 1];
  const next = month === 12 ? [year + 1, 1] : [year, month + 1];
  const events = (data.events || []).filter((ev) => {
    const s = ev.startDate || String(ev.start || '').slice(0, 10);
    const en = ev.endDate || String(ev.end || '').slice(0, 10) || s;
    return s && s <= lastStr && en >= firstStr;
  });
  const exams = mergedExams(data).filter((x) => { const d = x.day || String(x.date).slice(0, 10); return d >= firstStr && d <= lastStr; });
  const absEntry = (app.absCache || {})[key];
  const absences = absEntry && absEntry.items ? absEntry.items : (key === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}` ? (data.absenceCalendar || []) : []);
  const cells = monthGrid(year, month);
  const loading = app.calLoading === key;

  // Select today if it has something, otherwise the first busy day of the month.
  const contentDays = new Set();
  for (const ev of events) {
    const s = ev.startDate || String(ev.start || '').slice(0, 10);
    const en = ev.endDate || String(ev.end || '').slice(0, 10) || s;
    const a = (s && s > firstStr) ? U.parseDate(s) : new Date(year, month - 1, 1);
    const b = (en && en < lastStr) ? U.parseDate(en) : new Date(year, month - 1, lastDay);
    if (!a || !b) continue;
    for (let dd = new Date(a); dd <= b; dd = U.addDays(dd, 1)) contentDays.add(U.localDateStr(dd));
  }
  for (const ex of exams) contentDays.add(ex.day || String(ex.date).slice(0, 10));
  for (const ab of absences) contentDays.add(ab.date);
  let selectedDay = app.ui.calSelectedDay;
  if (!selectedDay || selectedDay < firstStr || selectedDay > lastStr) {
    if (contentDays.has(todayStr) && todayStr.slice(0, 7) === key) selectedDay = todayStr;
    else selectedDay = [...contentDays].sort()[0] || (todayStr.slice(0, 7) === key ? todayStr : firstStr);
  }

  const cellsHtml = cells.map((c) => {
    const evs = c.inMonth ? eventsOnDay(events, c.date) : [];
    const exs = c.inMonth ? exams.filter((x) => (x.day || String(x.date).slice(0, 10)) === c.date) : [];
    const abs = c.inMonth ? absences.filter((a) => a.date === c.date) : [];
    const chips = [];
    for (const ev of evs) {
      chips.push(`<span class="cal-chip ${chipClassForCategory(ev.category)}" title="${e(ev.name)}">${e(ev.name)}</span>`);
    }
    for (const ex of exs) {
      chips.push(`<span class="cal-chip exam" title="${e(ex.course)}">${e(ex.course)}</span>`);
    }
    const maxChips = 2;
    const extra = chips.length - maxChips;
    const cls = [
      c.inMonth ? '' : 'out', c.weekend ? 'weekend' : '', c.date === todayStr ? 'today' : '',
      selectedDay === c.date ? 'selected' : '', (chips.length || abs.length) ? 'has-items' : ''
    ].filter(Boolean).join(' ');
    return `<button type="button" class="cal-cell cal-cell-lg ${cls}" ${c.inMonth ? `data-action="cal-day" data-date="${c.date}"` : 'disabled'}>
      <div class="cal-cell-top"><span class="cal-day">${c.day}</span><span class="cal-cell-dots">${abs.slice(0, 4).map((a) => `<i class="abs-dot ${a.status === 'unjustified' ? 'danger' : a.status === 'nonjustified' ? 'amber' : 'info'}"></i>`).join('')}</span></div>
      <div class="cal-chips">${chips.slice(0, maxChips).join('')}${extra > 0 ? `<span class="cal-more">${e(t('calendar.more', { n: extra }))}</span>` : ''}</div>
    </button>`;
  }).join('');

  const dayEvents = eventsOnDay(events, selectedDay);
  const dayExams = exams.filter((x) => (x.day || String(x.date).slice(0, 10)) === selectedDay);
  const dayAbs = absences.filter((a) => a.date === selectedDay);
  const detailRows = [
    ...dayEvents.map((ev) => `<div class="cal-detail-row">
      <span class="cal-detail-dot ${chipClassForCategory(ev.category)}"></span>
      <div class="cd-main"><b>${e(ev.name)}</b><span>${e(U.fmtDate(ev.startDate || ev.start, 'short'))}${ev.endDate && ev.endDate !== ev.startDate ? ` – ${e(U.fmtDate(ev.endDate, 'short'))}` : ''}</span></div>
    </div>`),
    ...dayExams.map((x) => `<div class="cal-detail-row">
      <span class="cal-detail-ic exam">${icon('exams')}</span>
      <div class="cd-main"><b>${e(x.course)} — ${e(x.type || t('exams.assessment'))}</b><span>${e(U.fmtTimeRange(x.start, x.end))}${x.order ? ` · ${e(t('common.period', { n: x.order }))}` : ''}${x.teacher ? ` · ${e(x.teacher)}` : ''}</span></div>
    </div>`),
    ...dayAbs.map((a) => `<div class="cal-detail-row">
      <span class="cal-detail-ic abs">${icon('absences')}</span>
      <div class="cd-main"><b>${e(a.course)}</b><span>${e(a.statusLabel || t(`absences.type.${a.status === 'nonjustified' ? 'nonjustified' : a.status === 'unjustified' ? 'unjustified' : 'justified'}`))}${a.startTime ? ` · ${e(a.startTime)}` : ''}</span></div>
    </div>`)
  ];

  return `
  <div class="page-stack">
    <div class="schedule-bar card">
      <div class="week-nav">
        <button type="button" class="icon-btn" data-action="cal-month" data-year="${prev[0]}" data-month="${prev[1]}" title="${e(t('schedule.prev'))}">${icon('chevron-left')}</button>
        <div class="week-label"><span class="eyebrow">${icon('calendar')} ${e(t('calendar.title'))}</span><b>${e(U.monthLabel(year, month))}</b></div>
        <button type="button" class="icon-btn" data-action="cal-month" data-year="${next[0]}" data-month="${next[1]}" title="${e(t('schedule.next'))}">${icon('chevron-right')}</button>
        <button type="button" class="btn btn-soft btn-sm" data-action="cal-month" data-year="${now.getFullYear()}" data-month="${now.getMonth() + 1}" data-today="1">${e(t('calendar.today'))}</button>
      </div>
      <div class="schedule-meta">
        ${loading ? `<span class="chip chip-soft"><span class="spinner"></span> ${e(t('calendar.loading'))}</span>` : ''}
        <span class="chip chip-ghost"><i class="lg-dot indigo"></i>${e(t('calendar.events'))}</span>
        <span class="chip chip-ghost"><i class="lg-dot coral"></i>${e(t('calendar.exams'))}</span>
        <span class="chip chip-ghost"><i class="lg-dot info"></i>${e(t('calendar.absences'))}</span>
      </div>
    </div>
    <div class="grid cal-layout">
      <section class="card span-8 cal-card">
        <div class="cal-weekdays">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<span>${e(new Intl.DateTimeFormat(locale(), { weekday: 'short' }).format(U.addDays(U.mondayOf(new Date()), i)).replace('.', ''))}</span>`).join('')}</div>
        <div class="cal-grid cal-grid-lg">${cellsHtml}</div>
      </section>
      <section class="card span-4 cal-detail">
        <div class="card-head"><h3 class="card-title">${e(t('calendar.day_details', { date: U.fmtDate(selectedDay, 'long') }))}</h3></div>
        ${detailRows.length ? `${detailRows.join('')}` : emptyState('calendar', t('calendar.no_details'))}
        <div class="cal-legend">
          <span><i class="lg-dot indigo"></i>${e(t('calendar.events'))}</span>
          <span><i class="lg-dot coral"></i>${e(t('calendar.exams'))}</span>
          <span><i class="lg-dot info"></i>${e(t('calendar.absences'))}</span>
        </div>
      </section>
    </div>
  </div>`;
}
