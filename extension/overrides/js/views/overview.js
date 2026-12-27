// Overview (dashboard) page.
import { t } from '../i18n.js';
import { icon } from '../icons.js';
import * as U from '../util.js';
import { ring, absenceDonut, gradeDistribution } from '../charts.js';
import {
  e, gradePill, changeInfo, greetingKey, todaySchedule, minutesOfDay, shortWhen, shortDate,
  avatar, emptyState, sectionHead, studentName
} from './common.js';

function upcomingExams(data, todayStr) {
  const list = (data.exams && data.exams.length ? data.exams : data.assessmentsDashboard) || [];
  const seen = new Set();
  return list.filter((x) => {
    const key = `${x.course}|${x.type}|${x.date}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return x.day && x.day >= todayStr;
  }).sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function nextCard(app, now) {
  const data = app.state.data;
  const todayStr = U.localDateStr(now);
  const items = todaySchedule(app);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const active = items.filter((it) => it.status !== 'not_held');
  const current = active.find((it) => {
    const s = minutesOfDay(it.start), en = minutesOfDay(it.end);
    return s !== null && en !== null && s <= nowMin && nowMin < en;
  });
  const next = active.find((it) => { const s = minutesOfDay(it.start); return s !== null && s > nowMin; });
  const nextIdx = next ? items.indexOf(next) : -1;
  const tomorrow = U.localDateStr(U.addDays(now, 1));
  const tomorrowFirst = [...((data.schedule && data.schedule.items) || []), ...(data.scheduleToday || [])]
    .filter((it) => it.date === tomorrow && it.status !== 'not_held')
    .sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')))[0];

  let hero = '';
  let eyebrow = t('overview.next.title');
  let chip = '';
  if (current) {
    eyebrow = t('overview.next.now');
    const sMs = U.parseDate(current.start)?.getTime() || now.getTime();
    const eMs = U.parseDate(current.end)?.getTime() || now.getTime();
    const total = Math.max(60000, eMs - sMs);
    const elapsed = U.clamp(((now.getTime() - sMs) / total) * 100, 0, 100);
    chip = `<span class="chip chip-live"><span class="pulse-dot"></span><span data-deadline="${eMs}" data-deadline-fmt="left">${e(t('overview.next.remaining', { time: U.remainingShort(eMs - now.getTime()) }))}</span></span>`;
    hero = `
      <div class="next-main">
        <h2 class="next-course">${e(current.course)}</h2>
        <div class="next-meta">
          <span>${icon('clock')} ${e(U.fmtTimeRange(current.start, current.end))}</span>
          ${current.room ? `<span>${icon('map-pin')} ${e(t('overview.next.room', { room: current.room }))}</span>` : ''}
          ${current.teacher ? `<span>${icon('user')} ${e(current.teacher)}</span>` : ''}
        </div>
        <div class="progress next-progress"><div class="progress-fill" style="width:${elapsed.toFixed(1)}%"></div></div>
      </div>`;
  } else if (next) {
    const sMs = U.parseDate(next.start)?.getTime() || now.getTime();
    chip = `<span class="chip chip-accent" data-deadline="${sMs}" data-deadline-fmt="in">${e(t('overview.next.in', { time: U.remainingShort(sMs - now.getTime()) }))}</span>`;
    hero = `
      <div class="next-main">
        <h2 class="next-course">${e(next.course)}</h2>
        <div class="next-meta">
          <span>${icon('clock')} ${e(U.fmtTimeRange(next.start, next.end))}</span>
          ${next.room ? `<span>${icon('map-pin')} ${e(t('overview.next.room', { room: next.room }))}</span>` : ''}
          ${next.teacher ? `<span>${icon('user')} ${e(next.teacher)}</span>` : ''}
        </div>
        <div class="next-sub">${e(t('overview.next.starts', { time: U.fmtTime(next.start) }))}${nextIdx >= 0 ? ` · ${e(t('common.period', { n: nextIdx + 1 }))}` : ''}</div>
      </div>`;
  } else if (active.length) {
    eyebrow = t('overview.next.title');
    hero = `<div class="next-done"><div class="next-course">${e(t('overview.next.done'))}</div>
      <div class="next-sub">${e(t('overview.next.done_sub'))}${tomorrowFirst ? ` · ${e(t('overview.next.tomorrow', { course: tomorrowFirst.course, time: U.fmtTime(tomorrowFirst.start) }))}` : ''}</div></div>`;
  } else {
    const weekend = [0, 6].includes(now.getDay());
    hero = `<div class="next-done"><div class="next-course">${e(weekend ? t('overview.next.none') : t('overview.next.done'))}</div>
      <div class="next-sub">${e(weekend ? t('overview.next.none_sub') : t('overview.next.done_sub'))}${tomorrowFirst ? ` · ${e(t('overview.next.tomorrow', { course: tomorrowFirst.course, time: U.fmtTime(tomorrowFirst.start) }))}` : ''}</div></div>`;
  }

  const timeline = items.slice(0, 6).map((it, idx) => {
    const s = minutesOfDay(it.start), en = minutesOfDay(it.end);
    const isNow = s !== null && en !== null && s <= nowMin && nowMin < en && it.status !== 'not_held';
    const isNext = next && String(it.id) === String(next.id) && String(it.start) === String(next.start);
    const cancelled = it.status === 'not_held';
    return `<div class="timeline-row ${isNow ? 'is-now' : ''} ${isNext ? 'is-next' : ''} ${cancelled ? 'is-cancelled' : ''}">
      <span class="tl-time">${e(U.fmtTime(it.start))}</span>
      <span class="tl-dot"></span>
      <div class="tl-main"><span class="tl-course">${e(it.course)}</span>
        <span class="tl-meta">${[it.room ? t('overview.next.room', { room: it.room }) : '', it.teacher || '', cancelled ? t('schedule.cancelled') : ''].filter(Boolean).map(e).join(' · ')}</span></div>
      ${isNow ? `<span class="chip chip-live tiny">${e(t('schedule.now'))}</span>` : isNext ? `<span class="chip chip-accent tiny">${e(t('common.period', { n: idx + 1 }))}</span>` : ''}
    </div>`;
  }).join('');

  return `
  <section class="card hero-next">
    <div class="hero-next-top">
      <div class="eyebrow">${icon('clock')} ${e(eyebrow)}</div>
      ${chip}
    </div>
    ${hero}
    ${timeline ? `<div class="timeline"><div class="timeline-title">${e(t('overview.next.today_timeline'))}</div>${timeline}</div>` : ''}
    <div class="card-foot"><button class="link-btn" data-route="schedule">${e(t('overview.next.full_week'))} ${icon('arrow-right', 'ic-sm')}</button></div>
  </section>`;
}

function avgCard(app) {
  const g = app.state.data.grades || {};
  const has = g.overallAverage !== null && g.overallAverage !== undefined;
  const hasRule = g.overallRounded !== null && g.overallRounded !== undefined;
  const word = has ? (hasRule ? U.gradeWord(g.overallRounded) : U.averageWord(g.overallAverage)) : t('overview.avg.none');
  let best = null;
  for (const c of (g.courses || [])) {
    if (c.average !== null && c.average !== undefined && (!best || c.average > best.average)) best = c;
  }
  return `
  <section class="card hero-avg">
    <div class="hero-avg-head">
      <div>
        <div class="eyebrow">${icon('award')} ${e(t('overview.avg.title'))}</div>
        <div class="avg-word">${e(word)}</div>
        ${has ? `<div class="avg-sub muted">${e(t('overview.avg.sub', { n: g.totalGrades || 0, c: g.courseCount || 0 }))}</div>` : ''}
      </div>
      <button class="icon-btn" data-route="grades" title="${e(t('overview.all_grades'))}">${icon('arrow-up-right')}</button>
    </div>
    <div class="hero-avg-body">
      ${ring(has ? g.overallAverage : 0, { size: 166, sub: has ? t('overview.avg.of') : '', gid: 'ovRing' })}
      <div class="avg-side">
        <div class="avg-stat"><b>${e(hasRule ? String(g.overallRounded) : '—')}</b><span>${e(t('overview.avg.success'))}</span></div>
        ${has ? `<div class="avg-dist"><div class="avg-dist-title">${e(t('grades.distribution'))}</div>${gradeDistribution(g.distribution)}</div>` : ''}
      </div>
    </div>
    ${best ? `<div class="hero-avg-foot"><span class="chip chip-mint tiny">${icon('star')} ${e(t('grades.best'))}</span><b>${e(best.name)}</b><span class="muted">${e(U.fmtNum(best.average, 2))}</span></div>` : ''}
  </section>`;
}

function changesStrip(app) {
  const changes = (app.state.changes && app.state.changes.unseen) || [];
  if (!changes.length) return '';
  const chips = changes.slice(0, 6).map((ch) => {
    const info = changeInfo(ch);
    return `<span class="change-pill ${info.cls}"><span class="chg-ic">${icon(info.icon)}</span><span class="chg-text"><b>${e(info.title)}</b>${info.detail ? `<small>${e(info.detail)}</small>` : ''}</span></span>`;
  }).join('');
  return `
  <section class="card changes-strip">
    <div class="changes-head">
      <div class="eyebrow">${icon('sparkle')} ${e(t('overview.new_changes'))}</div>
      <button class="btn btn-ghost btn-sm" data-action="dismiss-changes">${icon('check')} ${e(t('overview.dismiss'))}</button>
    </div>
    <div class="changes-row">${chips}${changes.length > 6 ? `<span class="chip chip-soft">+${changes.length - 6}</span>` : ''}</div>
  </section>`;
}

export function renderOverview(app) {
  const data = app.state.data;
  const now = new Date();
  const todayStr = U.localDateStr(now);
  const grades = data.grades || {};
  const abs = data.absences || {};
  const profile = data.profile || {};
  const convs = (data.messages && data.messages.conversations) || [];
  const unreadTotal = (data.messages && data.messages.unreadTotal) || 0;
  const unreadConvs = convs.filter((c) => c.unread).length;
  const examsUp = upcomingExams(data, todayStr);
  const nextExam = examsUp[0];
  const notifCount = (data.notifications && data.notifications.count) || 0;

  const stats = [
    { route: 'absences', icon: 'absences', cls: 'tile-amber', value: abs.total || 0, label: t('overview.stat.absences'), sub: t('overview.stat.absences_sub', { j: abs.justified || 0, u: abs.unjustified || 0 }) },
    { route: 'exams', icon: 'exams', cls: 'tile-violet', value: examsUp.length, label: t('overview.stat.exams'), sub: nextExam ? t('overview.stat.exams_sub', { when: shortWhen(nextExam.date) }) : t('overview.stat.exams_none') },
    { route: 'messages', icon: 'messages', cls: 'tile-coral', value: unreadTotal, label: t('overview.stat.unread'), sub: unreadTotal === 0 ? t('overview.stat.unread_sub0') : unreadConvs === 1 ? t('overview.stat.unread_sub1') : t('overview.stat.unread_sub', { n: unreadConvs }) },
    { route: 'settings', icon: 'bell', cls: 'tile-indigo', value: notifCount, label: t('overview.stat.notifications'), sub: t('overview.stat.notifications_sub') }
  ];

  let recent = (data.gradesRecent || []).slice(0, 5);
  if (!recent.length && grades.courses) {
    for (const c of grades.courses) {
      for (const g of (c.grades || []).slice(-1)) {
        recent.push({ course: c.name, label: g.label, value: g.value, assessmentType: '', date: '' });
      }
    }
    recent = recent.slice(0, 5);
  }
  const gradesHtml = recent.length
    ? recent.map((g) => `
        <div class="list-row">
          ${gradePill(g.label, g.value, 'lg')}
          <div class="list-main"><div class="list-title">${e(g.course)}</div><div class="list-sub">${e(g.assessmentType || t('exams.assessment'))}</div></div>
          <div class="list-side">${g.date ? e(U.relTime(g.date, now)) : ''}</div>
        </div>`).join('')
    : emptyState('grades', t('overview.no_grades'));

  const examsHtml = examsUp.length
    ? examsUp.slice(0, 4).map((x) => `
        <div class="exam-mini">
          <div class="date-badge"><b>${e(String(U.parseDate(x.date)?.getDate() || ''))}</b><span>${e(U.fmtDate(x.date, 'month'))}</span></div>
          <div class="exam-mini-main"><div class="list-title">${e(x.course)}</div><div class="list-sub">${e(x.type || '')}${x.order ? ` · ${e(t('common.period', { n: x.order }))}` : ''}</div></div>
          <span class="chip ${U.daysUntil(x.date) <= 2 ? 'chip-warn' : 'chip-soft'}">${e(shortWhen(x.date))}</span>
        </div>`).join('')
    : emptyState('exams', t('overview.no_exams'));

  const convHtml = convs.length
    ? convs.slice(0, 4).map((c) => `
        <button class="conv-mini ${c.unread ? 'unread' : ''}" data-action="open-conv" data-id="${e(c.conversationId)}">
          ${avatar(c.name, c.picture, 'sm')}
          <div class="conv-mini-main">
            <div class="conv-mini-top"><b>${e(c.name)}</b><span>${c.lastMessage?.sentAt ? e(U.relTime(c.lastMessage.sentAt, now)) : ''}</span></div>
            <div class="conv-mini-bottom">${c.lastMessage?.content ? `${c.lastMessage.senderId && c.lastMessage.senderId === ((data.profile || {}).id) ? e(t('messages.you')) + ': ' : ''}${e(U.truncate(c.lastMessage.content, 62))}` : ''}</div>
          </div>
          ${c.unread ? '<span class="unread-dot"></span>' : ''}
        </button>`).join('')
    : emptyState('messages', t('overview.no_messages'));

  const annItems = ((data.announcements && data.announcements.active && data.announcements.active.items) || []).slice(0, 2);
  const annHtml = annItems.length
    ? annItems.map((a) => `
        <button class="ann-mini" data-action="open-announcement" data-id="${e(a.id)}">
          <div class="ann-mini-date">${e(U.fmtDate(a.createdAt, 'short'))}</div>
          <div class="ann-mini-title">${e(a.title)}</div>
          <div class="ann-mini-snip">${e(U.truncate(a.contentText || a.content || '', 96))}</div>
        </button>`).join('')
    : emptyState('announcements', t('overview.no_announcements'));

  const behaviour = abs.behaviour || '—';
  const statsHtml = `<div class="stats-row">
      ${stats.map((s) => `
        <button class="stat-card ${s.cls}" data-route="${s.route}">
          <span class="stat-ic">${icon(s.icon)}</span>
          <span class="stat-body"><b class="stat-value">${e(String(s.value))}</b><span class="stat-label">${e(s.label)}</span><small>${e(s.sub)}</small></span>
        </button>`).join('')}
    </div>`;
  const compactNext = todaySchedule(app).length === 0;

  return `
  <div class="page-stack">
    <header class="page-head overview-head">
      <div>
        <div class="eyebrow">${e(U.fmtDate(now, 'long'))}</div>
        <h1 class="greeting">${e(t(greetingKey(now)))}${studentName(app) ? `, <span class="grad-text">${e(studentName(app))}</span>` : ''}</h1>
      </div>
    </header>

    ${changesStrip(app)}

    <div class="grid overview-top${compactNext ? ' ov-top-compact' : ''}">
      ${compactNext
        ? `<div class="ov-top-left">${nextCard(app, now)}${statsHtml}</div>${avgCard(app)}`
        : `${nextCard(app, now)}${avgCard(app)}`}
    </div>

    ${compactNext ? '' : statsHtml}

    <div class="grid overview-mid">
      <section class="card span-7">
        ${sectionHead(t('overview.latest_grades'), t('overview.all_grades'), 'grades')}
        <div class="list">${gradesHtml}</div>
      </section>
      <section class="card span-5">
        ${sectionHead(t('overview.upcoming_exams'), t('overview.all_exams'), 'exams')}
        <div class="exam-mini-list">${examsHtml}</div>
      </section>
    </div>

    <div class="grid overview-bottom">
      <section class="card span-5">
        ${sectionHead(t('overview.messages'), t('overview.all_messages'), 'messages')}
        <div class="conv-mini-list">${convHtml}</div>
      </section>
      <section class="card span-4">
        ${sectionHead(t('overview.announcements'), t('overview.all_announcements'), 'announcements')}
        <div class="ann-mini-list">${annHtml}</div>
      </section>
      <section class="card span-3 abs-mini-card">
        ${sectionHead(t('overview.absences'), t('overview.all_absences'), 'absences')}
        <div class="abs-mini-top">
          ${absenceDonut({ justified: abs.justified || 0, unjustified: abs.unjustified || 0, nonJustified: abs.nonJustified || 0, total: abs.total || 0, size: 112 })}
          <div class="abs-mini-legend">
            <div><i class="lg-dot info"></i><span>${e(t('absences.justified'))}</span><b>${abs.justified || 0}</b></div>
            <div><i class="lg-dot danger"></i><span>${e(t('absences.unjustified'))}</span><b>${abs.unjustified || 0}</b></div>
            <div><i class="lg-dot amber"></i><span>${e(t('absences.nonjustified'))}</span><b>${abs.nonJustified || 0}</b></div>
          </div>
        </div>
        <div class="behaviour-row"><span class="list-sub">${e(t('overview.behaviour'))}</span><span class="chip chip-soft">${e(behaviour)}</span></div>
        ${(data.absencesRecent || []).length ? `<div class="abs-recent">${data.absencesRecent.slice(0, 2).map((a) => `
          <div class="abs-recent-row"><span class="list-title">${e(a.course)}</span><span class="list-sub">${e(a.type)}</span><span class="list-side">${a.date ? e(U.fmtDate(a.date, 'short')) : ''}</span></div>`).join('')}</div>` : ''}
      </section>
    </div>
  </div>`;
}
