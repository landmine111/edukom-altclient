// Grades, schedule, absences, and exams pages.
import { t, locale, getLang } from '../i18n.js';
import { icon } from '../icons.js';
import * as U from '../util.js';
import { ring, gradeDistribution, absenceDonut, progressBar } from '../charts.js';
import { e, gradePill, emptyState, sectionHead, shortDate, shortWhen } from './common.js';

// Grades
function courseCard(course, sem) {
  let groups = [1, 2].map((s) => ({ sem: s, grades: (course.grades || []).filter((g) => g.semester === s) }));
  if (sem !== 'all') groups = groups.filter((g) => String(g.sem) === String(sem));
  groups = groups.filter((g) => g.grades.length > 0);
  const finals = course.finalGrades || [];
  const avg = course.average;
  const body = [];
  for (const grp of groups) {
    body.push(`<div class="sem-group">
      <div class="sem-label">${e(grp.sem === 1 ? t('grades.sem_1_short') : t('grades.sem_2_short'))}</div>
      <div class="pill-row">${grp.grades.map((g) => gradePill(g.label, g.value)).join('')}</div>
    </div>`);
  }
  // Use Edukom's final grade, or round the subject average half-up.
  const apiVals = finals.map((f) => f.value).filter((v) => v);
  const effective = course.finalGrade != null
    ? course.finalGrade
    : (apiVals.length ? apiVals[apiVals.length - 1] : (course.roundedGrade != null ? course.roundedGrade : null));
  const fromApi = !!course.finalFromApi || apiVals.length > 0;
  if (effective != null) {
    const hint = course.average != null ? t('grades.round_hint', { avg: U.fmtNum(course.average, 2), final: effective }) : '';
    body.push(`<div class="final-row" title="${e(hint)}">
      <span class="final-label">${icon('star')} ${e(t('grades.final'))}</span>
      <span class="grade-pill final ${U.gradeClass(effective)}">${e(`${U.gradeWord(effective)} (${effective})`)}</span>
      ${fromApi ? '' : `<span class="chip chip-ghost tiny computed-tag" title="${e(hint)}">${e(t('grades.calculated'))}</span>`}
    </div>`);
  }
  if (!body.length) body.push(`<div class="muted small">${e(t('grades.no_sem'))}</div>`);
  const semAvg = (s) => {
    const vals = (course.grades || []).filter((g) => g.semester === s && typeof g.value === 'number' && g.value >= 1 && g.value <= 5).map((g) => g.value);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const a1 = semAvg(1), a2 = semAvg(2);
  if (a1 != null && a2 != null) {
    const delta = a2 - a1;
    const cls = delta > 0.004 ? 'up' : delta < -0.004 ? 'down' : 'flat';
    const arrow = cls === 'up' ? '▲' : cls === 'down' ? '▼' : '=';
    const deltaTxt = cls === 'flat' ? '0.00' : `${delta > 0 ? '+' : '-'}${U.fmtNum(Math.abs(delta), 2)}`;
    body.push(`<div class="trend-row"><span class="muted small">${icon('trending-up', 'ic-xs')} ${e(t('grades.trend_label', { a: U.fmtNum(a1, 2), b: U.fmtNum(a2, 2) }))}</span><span class="chip tiny trend-chip ${cls}">${arrow} ${e(deltaTxt)}</span></div>`);
  }
  const avgCls = avg !== null && avg !== undefined ? U.gradeClass(Math.round(avg)) : 'g-0';
  return `
  <article class="course-card">
    <div class="course-head">
      <div class="course-title-wrap">
        <h3 class="course-name">${e(course.name)}</h3>
        <span class="chip chip-ghost tiny">${e(course.required ? t('grades.required') : t('grades.elective'))}</span>
      </div>
      <div class="course-avg ${avgCls}">
        ${avg !== null && avg !== undefined ? `<b>${e(U.fmtNum(avg, 2))}</b><span>${e(t('grades.avg'))}</span>` : '<span>—</span>'}
      </div>
    </div>
    <div class="course-body">${body.join('')}</div>
  </article>`;
}

const GRADE_SORTS = ['default', 'avg_desc', 'avg_asc', 'count_desc', 'count_asc', 'name_asc'];
const PLANNER_TARGETS = [4.0, 4.25, 4.5, 4.75, 5.0];

// Builds a realistic one-grade-per-subject plan, easiest subjects first.
export function plannerPlan(courses, target) {
  const finals = [];
  for (const c of courses || []) {
    const raw = c.finalGrade != null ? c.finalGrade : c.roundedGrade;
    if (raw == null) continue;
    const final = Number(raw);
    if (!Number.isFinite(final) || final < 1 || final > 5) continue;
    const avgNum = c.average == null ? NaN : Number(c.average);
    const average = Number.isFinite(avgNum) ? avgNum : null;
    const next = Math.min(5, Math.floor(final + 1e-9) + 1);
    const gap = final < 5 ? (average == null ? 99 : final + 0.5 - average) : null;
    finals.push({ name: c.name || '', final, average, next, gap });
  }
  const n = finals.length;
  if (!n) return null;
  const sum = finals.reduce((a, x) => a + x.final, 0);
  const avg = sum / n;
  const needSum = Math.ceil(target * n - 1e-9);
  const need = Math.max(0, needSum - sum);
  const pool = finals
    .filter((x) => x.final < 5 && x.next > x.final)
    .sort((a, b) => (a.gap - b.gap) || ((b.average ?? -1) - (a.average ?? -1)) || (b.final - a.final) || a.name.localeCompare(b.name));
  const capacity = pool.reduce((a, x) => a + (x.next - x.final), 0);
  const maxSum = sum + capacity;
  const maxAvg = maxSum / n;
  const status = need <= 0 ? 'reached' : need <= capacity ? 'reachable' : 'unreachable';
  const changes = [];
  if (status === 'reachable') {
    let left = need;
    for (const s of pool) {
      if (left <= 0) break;
      const step = Math.min(s.next - s.final, left);
      changes.push({ name: s.name, from: s.final, to: s.final + step, average: s.average, next: s.next, gap: s.gap });
      left -= step;
    }
  } else if (status === 'unreachable') {
    for (const s of pool) {
      changes.push({ name: s.name, from: s.final, to: s.next, average: s.average, next: s.next, gap: s.gap });
    }
  }
  return { n, sum, avg, target, needSum, need, capacity, maxSum, maxAvg, status, changes };
}

function compareHtml(app) {
  const open = !!app.ui.compareOpen;
  const cmp = app.compare || {};
  const years = cmp.data;
  const cur = Array.isArray(years) ? (years.find((y) => y.current) || years[0]) : null;
  const other = Array.isArray(years) ? years.find((y) => !y.current) : null;
  const fmtAvg = (v) => (v == null || isNaN(Number(v)) ? '—' : U.fmtNum(v, 2));
  let body = '';
  if (open) {
    if (cmp.loading && !Array.isArray(years)) {
      body = `<div class="g-tool-loading"><span class="spinner tiny"></span> ${e(t('common.loading'))}</div>`;
    } else if (!Array.isArray(years) || !years.length || !other || !cur) {
      body = `<div class="muted small">${e(t('grades.compare.none'))}</div>`;
    } else {
      const names = Array.from(new Set([...Object.keys(other.subjects || {}), ...Object.keys(cur.subjects || {})]));
      const rows = names.map((n) => {
        const a = (other.subjects || {})[n];
        const b = (cur.subjects || {})[n];
        const delta = a != null && b != null ? Number(b) - Number(a) : null;
        const dcls = delta == null ? 'flat' : delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
        const dtxt = delta == null ? '—' : delta === 0 ? '=' : `${delta > 0 ? '▲ +' : '▼ '}${Math.abs(delta)}`;
        return `<tr><td class="cmp-subj">${e(n)}</td>
          <td>${a != null ? `<span class="grade-pill ${U.gradeClass(a)} cmp-pill">${e(String(a))}</span>` : '—'}</td>
          <td>${b != null ? `<span class="grade-pill ${U.gradeClass(b)} cmp-pill">${e(String(b))}</span>` : '—'}</td>
          <td><span class="trend-chip ${dcls}">${e(dtxt)}</span></td></tr>`;
      }).join('');
      body = `
        <div class="compare-summary">
          <div class="cmp-year"><span class="chip chip-ghost tiny">${e(other.name || other.yearId || '')}</span><b>${e(fmtAvg(other.overallAverage))}</b><span class="muted small">${e(U.averageWord(other.overallAverage))} · ${e(t('grades.subjects'))}: ${e(String(other.courseCount || 0))}</span></div>
          <div class="cmp-arrow">→</div>
          <div class="cmp-year current"><span class="chip chip-accent tiny">${e(cur.name || cur.yearId || '')}</span><b>${e(fmtAvg(cur.overallAverage))}</b><span class="muted small">${e(U.averageWord(cur.overallAverage))} · ${e(t('grades.subjects'))}: ${e(String(cur.courseCount || 0))}</span></div>
        </div>
        <div class="compare-table-wrap"><table class="compare-table">
          <thead><tr><th>${e(t('grades.compare.subject'))}</th><th>${e(t('grades.compare.prev'))}</th><th>${e(t('grades.compare.now'))}</th><th>${e(t('grades.compare.change'))}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>`;
    }
  }
  return `<section class="card g-tool compare-card${open ? ' open' : ''}">
    <button type="button" class="g-tool-head" data-action="toggle-compare" aria-expanded="${open ? 'true' : 'false'}" aria-controls="compare-tool-body">
      <span class="g-tool-title">${icon('trending-up')} ${e(t('grades.compare.title'))}</span>
      ${other && cur ? `<span class="g-tool-meta">${e(other.name || '')} → ${e(cur.name || '')}</span>` : ''}
      <span class="g-tool-chev" aria-hidden="true">${icon('chevron-down')}</span>
    </button>
    ${open ? `<div class="g-tool-body" id="compare-tool-body">${body}</div>` : ''}
  </section>`;
}

// Official-style report card for printing.
const CERT_GRADE_WORD = { 5: 'Одличан', 4: 'Врло добар', 3: 'Добар', 2: 'Довољан', 1: 'Недовољан' };
const CERT_CONDUCT_WORD = {
  'примјерно': 'Примјерно', 'примерно': 'Примјерно', 'primjerno': 'Примјерно',
  'одлично': 'Одлично', 'odlicno': 'Одлично', 'одличан': 'Одличан', 'odlican': 'Одличан',
  'врло добро': 'Врло добро', 'vrlo dobro': 'Врло добро',
  'добро': 'Добро', 'dobro': 'Добро',
  'задовољавајуће': 'Задовољавајуће', 'zadovoljavajuce': 'Задовољавајуће',
  'лоше': 'Лоше', 'lose': 'Лоше'
};
const CERT_ROMAN = { '1': 'I', '2': 'II', '3': 'III', '4': 'IV' };
const CERT_WATERMARK = `<svg viewBox="0 0 200 220" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <g fill="none" stroke="#6d5d1f">
    <circle cx="100" cy="116" r="92" stroke-width="2.4"/>
    <circle cx="100" cy="116" r="84" stroke-width="1"/>
  </g>
  <path d="M100 42 L112 52 L132 47 L138 64 L154 74 L149 92 L160 116 L149 140 L154 158 L138 168 L132 185 L112 180 L100 190 L88 180 L68 185 L62 168 L46 158 L51 140 L40 116 L51 92 L46 74 L62 64 L68 47 L88 52 Z" fill="#6d5d1f"/>
  <path d="M100 60 V172 M72 116 H128" stroke="#f6efd0" stroke-width="8"/>
  <path d="M66 66 L100 50 L134 66 M100 50 V44 M86 38 H114 L107 50 H93 Z" fill="#6d5d1f" stroke="#6d5d1f" stroke-width="3" stroke-linejoin="round"/>
</svg>`;

function certHalfUp(v) {
  return Math.floor(Number(v) + 0.5 + 1e-9);
}

function certSemesterGrade(course, semester) {
  const vals = (course.grades || [])
    .filter((gr) => gr.semester === semester && typeof gr.value === 'number' && gr.value >= 1 && gr.value <= 5)
    .map((gr) => gr.value);
  if (!vals.length) return '';
  return String(Math.min(5, Math.max(1, certHalfUp(vals.reduce((a, b) => a + b, 0) / vals.length))));
}

function certFinalGrade(course) {
  const apiVals = (course.finalGrades || []).map((f) => f.value).filter((v) => v != null && v !== '');
  const f = course.finalGrade != null ? course.finalGrade
    : (apiVals.length ? apiVals[apiVals.length - 1] : (course.roundedGrade != null ? course.roundedGrade : null));
  if (f == null || f === '') return '';
  const n = Number(f);
  return Number.isFinite(n) ? String(n) : String(f);
}

function certSchoolKind(schoolName, profession) {
  const s = String(schoolName || '').toLowerCase();
  if (/гимназиј|gimnazij/.test(s)) return { type: 'гимназије', form: '19' };
  if (profession || /стручн|strucn|економск|ekonomsk|техничк|tehnick|медицинск|medicinsk|машинск|masinsk|грађевинск|gradjevinsk|трговинск|trgovinsk|угоститељск|ugostiteljsk|туристичк|turistick/.test(s)) {
    return { type: 'средње стручне школе', form: '20' };
  }
  return { type: 'средње школе', form: '20' };
}

function certConduct(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return CERT_CONDUCT_WORD[raw.toLowerCase()] || raw;
}

function certificateHtml(app) {
  const s = app.state || {};
  const g = (s.data && s.data.grades) || {};
  const courses = g.courses || [];
  const h = (s.data && s.data.header) || s.header || {};
  const profile = (s.data && s.data.profile) || {};
  const claims = (s.auth && s.auth.claims) || {};
  const abs = (s.data && s.data.absences) || {};
  const fullName = profile.fullName || claims.fullName || [profile.firstName, profile.lastName].filter(Boolean).join(' ') || '';
  const schoolRaw = String(h.schoolName || '').trim();
  const comma = schoolRaw.lastIndexOf(',');
  const schoolName = comma > 0 ? schoolRaw.slice(0, comma).trim() : schoolRaw;
  const schoolCity = comma > 0 ? schoolRaw.slice(comma + 1).trim() : '';
  const yearName = h.yearName || (s.currentYear && s.currentYear.name) || '';
  const profession = String(h.profession || '').trim();
  const kind = certSchoolKind(schoolRaw, profession);
  const code = String(h.classLevelCode || '').trim();
  const classLabel = CERT_ROMAN[code] ? `${CERT_ROMAN[code]} разред` : (String(h.classLevel || h.classLabel || '').trim() || '________ разред');
  const behaviour = certConduct(abs.behaviour);
  let overall = g.overallRounded != null && Number.isFinite(Number(g.overallRounded)) ? Number(g.overallRounded) : null;
  if (overall == null) {
    const finals = courses.map((c) => certFinalGrade(c)).filter((v) => v !== '').map(Number).filter((v) => Number.isFinite(v));
    if (finals.length) overall = Math.min(5, Math.max(1, certHalfUp(finals.reduce((a, b) => a + b, 0) / finals.length)));
  }
  const overallWord = overall != null ? (CERT_GRADE_WORD[overall] || '') : '';
  const avgTxt = g.overallAverage != null && !isNaN(Number(g.overallAverage)) ? U.fmtNum(g.overallAverage, 2) : '';
  const dots = (w) => `<span class="cert-dots ${w}"></span>`;
  const rows = courses.map((c) => `<tr>
      <td class="cert-subj">${e(c.name || '')}</td>
      <td class="cert-grade-cell"><span class="cert-grade-box">${e(certSemesterGrade(c, 1))}</span></td>
      <td class="cert-grade-cell"><span class="cert-grade-box">${e(certSemesterGrade(c, 2))}</span></td>
      <td class="cert-grade-cell cert-final-cell"><span class="cert-grade-box">${e(certFinalGrade(c))}</span></td>
    </tr>`).join('');
  return `<div class="cert-sheet" aria-hidden="true">
  <div class="cert-page">
    <div class="cert-frame">
      <div class="cert-inner">
        <div class="cert-wm">${CERT_WATERMARK}</div>
        <div class="cert-top"><span>Школска година ${e(yearName || '____/____')}.</span><span class="cert-prilog">Прилог 12</span></div>
        <div class="cert-state"><div>БОСНА И ХЕРЦЕГОВИНА</div><div>РЕПУБЛИКА СРПСКА</div></div>
        <div class="cert-school-row">
          <span class="cert-t">Средња школа</span>
          <span class="cert-fill">${e(schoolName || '')}</span>
          <span class="cert-t">у</span>
          <span class="cert-fill cert-fill-city">${e(schoolCity || '')}</span>
        </div>
        <div class="cert-small-row">
          <span>Дјеловодни број: ${dots('short')}/20${dots('tiny')} год.</span>
          <span>Рејон бр. матичне књиге: ${dots('short')}</span>
        </div>
        <div class="cert-legal">Школа је уписана у мрежу средњих школа одлуком Министарства просвјете и културе Републике Српске број ${dots('short')} од ${dots('short')} године.</div>
        <div class="cert-title">
          <h1>СВЈЕДОЧАНСТВО</h1>
          <div class="cert-subtitle">о завршеном разреду ${e(kind.type)}</div>
        </div>
        <div class="cert-student">
          <div class="cert-row cert-name-row"><span class="cert-t">Ученик/ца</span> <span class="cert-underline cert-u-name">${e(fullName)}</span> <span class="cert-italic">(име и презиме)</span></div>
          <div class="cert-row">рођен/а ${dots('mid')} године у ${dots('mid')}</div>
          <div class="cert-row">уписао/ла школске <b>${e(yearName || '____/____')}</b>. године у <b>${e(classLabel)}</b> ${e(kind.type)}</div>
          <div class="cert-row">смјер/занимање: <span class="cert-underline cert-u-prof">${e(profession || '')}</span></div>
          <div class="cert-row cert-intro">На крају школске године постигао/ла је сљедеће оцјене:</div>
        </div>
        <div class="cert-table-wrap">
        <table class="cert-table">
          <thead>
            <tr>
              <th class="cert-th-subj" rowspan="2">Предмет</th>
              <th colspan="3">Оцјене (бројчано) из предмета:</th>
            </tr>
            <tr><th>I полугодиште</th><th>II полугодиште</th><th>На крају године</th></tr>
          </thead>
          <tbody>
            ${rows}
            <tr class="cert-conduct-row"><td class="cert-subj">Владање</td><td colspan="3" class="cert-conduct-val">${e(behaviour || '')}</td></tr>
          </tbody>
        </table>
        </div>
        <div class="cert-summary">
          <div class="cert-summary-box">
            <span class="cert-summary-label">ОПШТИ УСПЈЕХ</span>
            <span class="cert-summary-val">${e(overallWord)}${overall != null ? ` (${overall})` : ''}</span>
            ${avgTxt ? `<span class="cert-summary-avg">просјек ${e(avgTxt)}</span>` : ''}
          </div>
        </div>
        <div class="cert-date">У ${dots('mid')}, ${dots('short')} године</div>
        <div class="cert-signs">
          <div class="cert-sign"><span class="cert-dots sig"></span><small>Одјељењски старјешина</small></div>
          <div class="cert-sign cert-mp"><span>М.П.</span></div>
          <div class="cert-sign"><span class="cert-dots sig"></span><small>Директор</small></div>
        </div>
        <div class="cert-foot"><span>Примјерак за штампу · Комапс</span><span>Образац број ${e(kind.form)}</span></div>
      </div>
    </div>
  </div>
</div>`;
}

function sortCourses(courses, mode) {
  const list = [...courses];
  const avg = (c) => (typeof c.average === 'number' ? c.average : -1);
  const count = (c) => c.gradeCount || (c.grades ? c.grades.length : 0);
  const nameKey = (c) => U.transliterateString(c.name || '').toLowerCase();
  const byName = (a, b) => nameKey(a).localeCompare(nameKey(b));
  if (mode === 'avg_desc') list.sort((a, b) => avg(b) - avg(a) || byName(a, b));
  else if (mode === 'avg_asc') list.sort((a, b) => (avg(a) < 0 ? 99 : avg(a)) - (avg(b) < 0 ? 99 : avg(b)) || byName(a, b));
  else if (mode === 'count_desc') list.sort((a, b) => count(b) - count(a) || avg(b) - avg(a) || byName(a, b));
  else if (mode === 'count_asc') list.sort((a, b) => count(a) - count(b) || avg(b) - avg(a) || byName(a, b));
  else if (mode === 'name_asc') list.sort(byName);
  return list;
}

export function renderGrades(app) {
  const g = app.state.data.grades || {};
  const courses = g.courses || [];
  const sem = app.ui.gradesSem || 'all';
  const sort = GRADE_SORTS.includes(app.ui.gradesSort) ? app.ui.gradesSort : 'default';
  const sortedCourses = sortCourses(courses, sort);
  const hasAvg = g.overallAverage !== null && g.overallAverage !== undefined;
  let best = null;
  for (const c of courses) {
    if (c.average !== null && c.average !== undefined && (!best || c.average > best.average)) best = c;
  }
  const filters = [['all', t('grades.sem_all')], ['1', t('grades.sem_1')], ['2', t('grades.sem_2')]];
  const curYear = app.state.currentYear || {};
  const summaryLabel = curYear.isArchived && curYear.name
    ? t('grades.summary_archived', { year: curYear.name })
    : t('grades.summary');
  const pTarget = Number(app.ui.plannerTarget) || 4.5;
  const plannerOpen = !!app.ui.plannerOpen;
  const plan = plannerPlan(courses, pTarget);
  const planRows = plan && plan.changes.length ? `<div class="plan-block">
      <div class="plan-block-label">${e(t(plan.status === 'unreachable' ? 'grades.planner.best' : 'grades.planner.plan', { k: plan.changes.length }))}</div>
      <ul class="plan-list">${plan.changes.map((ch) => `<li class="plan-row">
        <span class="plan-subj">${e(ch.name)}</span>
        <span class="plan-move"><span class="grade-pill ${U.gradeClass(ch.from)}">${e(String(ch.from))}</span><span class="plan-arrow" aria-hidden="true">→</span><span class="grade-pill ${U.gradeClass(ch.to)}">${e(String(ch.to))}</span></span>
        ${ch.average != null ? `<span class="plan-avg muted small">${e(t('grades.planner.avg_short', { avg: U.fmtNum(ch.average, 2) }))}</span>` : '<span class="plan-avg"></span>'}
      </li>`).join('')}</ul>
    </div>` : '';
  let planBody = '';
  if (plan) {
    if (plan.status === 'reached') {
      planBody = `<div class="planner-ok">${icon('check-circle')} <span>${e(t('grades.planner.already', { avg: U.fmtNum(plan.avg, 2), target: pTarget.toFixed(2) }))}</span></div>`;
    } else if (plan.status === 'unreachable') {
      planBody = `<div class="planner-bad">${icon('alert')} <span>${e(t('grades.planner.unreachable', { target: pTarget.toFixed(2), max: U.fmtNum(plan.maxAvg, 2) }))}</span></div>${planRows}`;
    } else {
      planBody = `<div class="planner-need">${icon('trending-up')} <span>${e(t('grades.planner.need', { points: plan.need, target: pTarget.toFixed(2) }))}</span></div>${planRows}`;
    }
  }
  const plannerHtml = `<section class="card g-tool planner-card${plannerOpen ? ' open' : ''}">
    <button type="button" class="g-tool-head" data-action="toggle-planner" aria-expanded="${plannerOpen ? 'true' : 'false'}" aria-controls="planner-tool-body">
      <span class="g-tool-title">${icon('award')} ${e(t('grades.planner.title'))}</span>
      ${plan ? `<span class="g-tool-meta">${e(t('grades.planner.avg_short', { avg: U.fmtNum(plan.avg, 2) }))} · ${e(t('grades.planner.target'))} ${pTarget.toFixed(2)}</span>` : ''}
      <span class="g-tool-chev" aria-hidden="true">${icon('chevron-down')}</span>
    </button>
    ${plannerOpen ? `<div class="g-tool-body" id="planner-tool-body">
      <div class="planner-head">
        <p class="muted small">${e(t('grades.planner.sub'))}</p>
        <div class="planner-targets" role="group" aria-label="${e(t('grades.planner.target'))}">
          ${PLANNER_TARGETS.map((v) => `<button type="button" class="seg ${Math.abs(pTarget - v) < 0.001 ? 'active' : ''}" data-action="planner-target" data-value="${v.toFixed(2)}" aria-pressed="${Math.abs(pTarget - v) < 0.001}">${v.toFixed(2)}</button>`).join('')}
        </div>
      </div>
      ${plan ? `<div class="planner-body">
        <div class="planner-now">${e(t('grades.planner.now', { avg: U.fmtNum(plan.avg, 2), word: U.averageWord(plan.avg), n: plan.n }))}</div>
        ${planBody}
        <div class="planner-note muted small">${e(t('grades.planner.note'))}</div>
      </div>` : `<div class="muted small">${e(t('grades.no_grades'))}</div>`}
    </div>` : ''}
  </section>`;

  return `
  <div class="page-stack">
    <div class="card grades-hero">
      <div class="gh-ring">
        ${ring(hasAvg ? g.overallAverage : 0, { size: 180, sub: hasAvg ? t('overview.avg.of') : '', gid: 'gradesRing', decimals: 2 })}
        <div class="gh-ring-caption">${e(hasAvg ? (g.overallRounded != null ? U.gradeWord(g.overallRounded) : U.averageWord(g.overallAverage)) : t('overview.avg.none'))}</div>
      </div>
      <div class="gh-main">
        <div class="eyebrow">${icon('award')} ${e(summaryLabel)}</div>
        <h2 class="gh-title">${e(t('grades.hero_title'))}</h2>
        <div class="gh-stats">
          <div class="mini-stat"><b>${e(g.overallRounded != null ? String(g.overallRounded) : '—')}</b><span>${e(t('grades.success'))}</span></div>
          <div class="mini-stat"><b>${e(String(g.totalGrades || 0))}</b><span>${e(t('grades.grades_count'))}</span></div>
          <div class="mini-stat"><b>${e(String(g.courseCount || 0))}</b><span>${e(t('grades.subjects'))}</span></div>
        </div>
        ${best ? `<div class="best-subject"><span class="chip chip-mint">${icon('star')} ${e(t('grades.best'))}</span><b>${e(best.name)}</b><span class="muted">${e(U.fmtNum(best.average, 2))}</span></div>` : ''}
      </div>
      <div class="gh-dist">
        <div class="eyebrow">${e(t('grades.distribution'))}</div>
        ${gradeDistribution(g.distribution)}
      </div>
    </div>

    <div class="grades-toolbar">
      <div class="segmented" role="tablist">
        ${filters.map(([val, label]) => `<button type="button" class="seg ${sem === val ? 'active' : ''}" data-action="grades-filter" data-value="${val}">${e(label)}</button>`).join('')}
      </div>
      <div class="grades-toolbar-right">
        <label class="sort-select" title="${e(t('grades.sort_label'))}">
          ${icon('sort')}
          <select id="grades-sort" data-input="grades-sort" aria-label="${e(t('grades.sort_label'))}">
            ${GRADE_SORTS.map((val) => `<option value="${val}"${sort === val ? ' selected' : ''}>${e(t(`grades.sort.${val}`))}</option>`).join('')}
          </select>
          ${icon('chevron-down', 'chev')}
        </label>
        <span class="muted small">${e(t('grades.subjects'))}: ${courses.length}</span>
        <button type="button" class="btn btn-soft btn-sm" data-action="grades-print">${icon('printer')} ${e(t('grades.print'))}</button>
        <button type="button" class="btn btn-soft btn-sm" data-action="grades-export-csv" title="CSV">${icon('download')} ${e(t('grades.export_csv'))}</button>
        <button type="button" class="btn btn-soft btn-sm" data-action="grades-export-json" title="JSON">${icon('download')} ${e(t('grades.export_json'))}</button>
      </div>
    </div>

    ${plannerHtml}
    ${compareHtml(app)}

    ${courses.length
      ? `<div class="courses-grid">${sortedCourses.map((c) => courseCard(c, sem)).join('')}</div>`
      : `<div class="card">${emptyState('grades', t('grades.no_grades'))}</div>`}

    ${certificateHtml(app)}
  </div>`;
}

// Schedule
function weekRangeLabel(mon) {
  const end = U.addDays(mon, 5);
  const sr = getLang() === 'sr';
  if (sr) {
    const a = `${mon.getDate()}.`;
    const b = `${end.getDate()}. ${end.getMonth() + 1}. ${end.getFullYear()}.`;
    if (mon.getMonth() === end.getMonth()) return `${mon.getDate()}. – ${end.getDate()}. ${end.getMonth() + 1}. ${end.getFullYear()}.`;
    return `${a} ${mon.getMonth() + 1}. ${mon.getFullYear()}. – ${b}`;
  }
  const loc = locale();
  const fmt = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short' });
  if (mon.getFullYear() !== end.getFullYear()) {
    return `${new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric' }).format(mon)} – ${new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric' }).format(end)}`;
  }
  return `${fmt.format(mon)} – ${fmt.format(end)}, ${end.getFullYear()}`;
}

function scheduleDayLabel(d) {
  const s = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function scheduleMetaChips(it) {
  const room = it.room ? String(it.room).trim() : '';
  const group = it.group ? String(it.group).trim() : '';
  const out = [];
  if (room) out.push(`<span class="chip chip-ghost tiny">${e(room)}</span>`);
  if (group && group !== room) out.push(`<span class="chip chip-ghost tiny">${e(group)}</span>`);
  return out.join('');
}

function scheduleFlags(it, isTodayCol, nowMin) {
  const s = it.start ? U.parseDate(it.start) : null;
  const en = it.end ? U.parseDate(it.end) : null;
  const cancelled = it.status === 'not_held';
  const isNow = isTodayCol && s && en && (s.getHours() * 60 + s.getMinutes()) <= nowMin && nowMin < (en.getHours() * 60 + en.getMinutes()) && !cancelled;
  return { cancelled, isNow };
}

function scheduleSkeleton() {
  const cols = Array.from({ length: 6 }, (_, i) => `<div class="week-col"><div class="week-col-head skeleton sk-line short"></div><div class="skeleton sk-card"></div><div class="skeleton sk-card"></div><div class="skeleton sk-card"></div></div>`).join('');
  const tabs = Array.from({ length: 6 }, () => `<div class="sday-tab skeleton"></div>`).join('');
  const rows = Array.from({ length: 4 }, () => `<div class="skeleton sk-card sday-skeleton-row"></div>`).join('');
  return `<div class="week-scroll"><div class="week-grid skeleton-grid">${cols}</div></div>
    <div class="day-agenda day-agenda-skeleton"><div class="sday-tabs">${tabs}</div>${rows}</div>`;
}

export function renderSchedule(app) {
  const now = new Date();
  const todayStr = U.localDateStr(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const thisMonday = U.localDateStr(U.mondayOf(now));
  const weekStart = app.ui.weekStart || thisMonday;
  const mon = U.parseDate(weekStart) || U.mondayOf(now);
  const entry = (app.weekCache || {})[weekStart];
  const week = entry && entry.week;
  const prevStart = U.localDateStr(U.addDays(mon, -7));
  const nextStart = U.localDateStr(U.addDays(mon, 7));
  const loading = entry && entry.loading;
  const items = (week && week.items) || [];

  const days = Array.from({ length: 6 }, (_, i) => {
    const d = U.addDays(mon, i);
    const ds = U.localDateStr(d);
    return {
      date: ds, d,
      items: items.filter((it) => it.date === ds).sort((a, b) => String(a.start).localeCompare(String(b.start)) || (a.order || 0) - (b.order || 0))
    };
  });

  // On narrow screens, keep the selected schedule day inside the visible week.
  let selDay = app.ui.scheduleDay;
  if (!selDay || !days.some((x) => x.date === selDay)) {
    selDay = days.some((x) => x.date === todayStr) ? todayStr : ((days.find((x) => x.items.length) || days[0]).date);
  }
  app.ui.scheduleDay = selDay;

  const cardHtml = (it, isTodayCol, compact) => {
    const { cancelled, isNow } = scheduleFlags(it, isTodayCol, nowMin);
    const badge = cancelled
      ? `<span class="chip chip-danger tiny">${e(t('schedule.cancelled'))}</span>`
      : isNow ? `<span class="chip chip-live tiny"><span class="pulse-dot"></span>${e(t('schedule.now'))}</span>` : '';
    if (compact) {
      return `<article class="agenda-card ${cancelled ? 'cancelled' : ''} ${isNow ? 'now' : ''}">
        <div class="agenda-time"><b>${e(U.fmtTime(it.start) || '\u2014')}</b>${it.end ? `<span>${e(U.fmtTime(it.end))}</span>` : ''}</div>
        <div class="agenda-main">
          <div class="agenda-top">
            <div class="agenda-course">${e(it.course)}</div>
            ${badge}
          </div>
          ${it.teacher ? `<div class="agenda-teacher">${e(it.teacher)}</div>` : ''}
          ${(it.room || it.group) ? `<div class="agenda-meta">${scheduleMetaChips(it)}</div>` : ''}
        </div>
      </article>`;
    }
    return `<article class="class-card ${cancelled ? 'cancelled' : ''} ${isNow ? 'now' : ''}">
      <div class="cc-top">
        <span class="cc-time">${e(U.fmtTimeRange(it.start, it.end))}</span>
        ${badge}
      </div>
      <div class="cc-course">${e(it.course)}</div>
      ${it.teacher ? `<div class="cc-teacher">${e(it.teacher)}</div>` : ''}
      ${(it.room || it.group) ? `<div class="cc-meta">${scheduleMetaChips(it)}</div>` : ''}
    </article>`;
  };

  let body = '';
  if (!entry || (loading && !items.length)) {
    body = scheduleSkeleton();
  } else if (entry.error && !items.length) {
    body = `<div class="card">${emptyState('wifi-off', t('schedule.offline_missing'), entry.error)}</div>`;
  } else if (!items.length) {
    body = `<div class="card">${emptyState('calendar', t('schedule.no_classes'), t('schedule.no_classes_sub'))}</div>`;
  } else {
    const weekHtml = `<div class="week-scroll"><div class="week-grid">
      ${days.map(({ date, d, items: list }) => {
        const isTodayCol = date === todayStr;
        const isWeekend = [0, 6].includes(d.getDay());
        const cards = list.map((it) => cardHtml(it, isTodayCol, false)).join('');
        return `<div class="week-col ${isTodayCol ? 'today' : ''} ${isWeekend ? 'weekend' : ''}">
          <div class="week-col-head">
            <span class="wc-day">${e(U.fmtWeekdayShort(date))}</span>
            <span class="wc-date">${d.getDate()}</span>
            ${isTodayCol ? `<span class="wc-today-dot"></span>` : ''}
          </div>
          <div class="week-col-body">${cards || '<div class="no-class">\u2014</div>'}</div>
        </div>`;
      }).join('')}
    </div></div>`;

    const sel = days.find((x) => x.date === selDay) || days[0];
    const tabs = days.map(({ date, d, items: list }) => {
      const on = date === selDay;
      const isToday = date === todayStr;
      return `<button type="button" class="sday-tab ${on ? 'active' : ''} ${isToday ? 'today' : ''}" data-action="schedule-day" data-date="${date}" role="tab" aria-selected="${on}">
        <span class="sday-name">${e(U.fmtWeekdayShort(date))}</span>
        <b class="sday-num">${d.getDate()}</b>
        <i class="sday-dot ${list.length ? 'has' : ''}"></i>
      </button>`;
    }).join('');
    const dayCards = sel.items.map((it) => cardHtml(it, sel.date === todayStr, true)).join('');
    const dayAgenda = `<div class="day-agenda">
      <div class="sday-tabs" role="tablist" aria-label="${e(t('schedule.title'))}">${tabs}</div>
      <div class="sday-head">
        <b>${e(scheduleDayLabel(sel.d))}</b>
        ${sel.items.length ? `<span class="chip chip-ghost tiny">${e(t('schedule.class_count', { n: sel.items.length }))}</span>` : ''}
      </div>
      <div class="sday-list" role="tabpanel">${dayCards || `<div class="card">${emptyState('calendar', t('schedule.no_classes_day'))}</div>`}</div>
    </div>`;
    body = weekHtml + dayAgenda;
  }

  return `
  <div class="page-stack">
    <div class="schedule-bar card">
      <div class="week-nav">
        <button type="button" class="icon-btn" data-action="schedule-nav" data-start="${prevStart}" title="${e(t('schedule.prev'))}">${icon('chevron-left')}</button>
        <div class="week-label">
          <span class="eyebrow">${e(t('schedule.title'))}</span>
          <b>${e(weekRangeLabel(mon))}</b>
        </div>
        <button type="button" class="icon-btn" data-action="schedule-nav" data-start="${nextStart}" title="${e(t('schedule.next'))}">${icon('chevron-right')}</button>
        <button type="button" class="btn btn-soft btn-sm" data-action="schedule-nav" data-start="${thisMonday}">${e(t('schedule.today'))}</button>
      </div>
      <div class="schedule-meta">
        ${loading ? `<span class="chip chip-soft"><span class="spinner"></span> ${e(t('schedule.loading'))}</span>` : ''}
        ${entry && entry.cached && !loading ? `<span class="chip chip-warn">${icon('layers')} ${e(t('schedule.cached'))}${entry.fetched_at ? ` · ${e(U.fmtDate(entry.fetched_at, 'datetime'))}` : ''}</span>` : ''}
        ${items.length ? `<span class="chip chip-ghost">${icon('schedule')} ${e(t('schedule.class_count', { n: items.length }))}</span>` : ''}
        <button type="button" class="btn btn-soft btn-sm sched-export" data-action="schedule-export-ics">${icon('calendar')} ${e(t('schedule.export_ics'))}</button>
      </div>
    </div>
    ${body}
    ${items.length ? `<div class="legend-note">${icon('info')} ${e(t('schedule.legend'))}</div>` : ''}
  </div>`;
}

// Absences
function monthGrid(year, month) {
  const first = new Date(year, month - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;
  const cells = [];
  const start = U.addDays(first, -offset);
  for (let i = 0; i < totalCells; i++) {
    const d = U.addDays(start, i);
    cells.push({ date: U.localDateStr(d), day: d.getDate(), inMonth: d.getMonth() === month - 1, weekend: [0, 6].includes(d.getDay()) });
  }
  return cells;
}

function statusOf(item) {
  if (item.status === 'unjustified') return { cls: 'danger', key: 'absences.type.unjustified' };
  if (item.status === 'nonjustified') return { cls: 'amber', key: 'absences.type.nonjustified' };
  return { cls: 'info', key: 'absences.type.justified' };
}

export function renderAbsences(app) {
  const data = app.state.data;
  const abs = data.absences || {};
  const now = new Date();
  const year = app.ui.absYear || now.getFullYear();
  const month = app.ui.absMonth || (now.getMonth() + 1);
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const entry = (app.absCache || {})[key];
  const items = (entry && entry.items) || [];
  const selectedDate = app.ui.absSelectedDay || null;
  const processing = entry && entry.loading;
  const prev = month === 1 ? [year - 1, 12] : [year, month - 1];
  const next = month === 12 ? [year + 1, 1] : [year, month + 1];
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells = monthGrid(year, month);
  const todayStr = U.localDateStr(now);
  const byDate = {};
  for (const it of items) { (byDate[it.date] = byDate[it.date] || []).push(it); }
  const shown = selectedDate ? (byDate[selectedDate] || []) : items;

  const statCards = [
    ['total', abs.total || 0, 'tile-indigo', 'layers'],
    ['justified', abs.justified || 0, 'tile-blue', 'check-circle'],
    ['unjustified', abs.unjustified || 0, 'tile-red', 'alert'],
    ['nonjustified', abs.nonJustified || 0, 'tile-amber', 'clock']
  ].map(([keyName, val, cls, ic]) => `
    <div class="abs-stat ${cls}">
      <span class="stat-ic">${icon(ic)}</span>
      <div><b>${val}</b><span>${e(t(`absences.${keyName}`))}</span></div>
    </div>`).join('');

  const cellsHtml = cells.map((c) => {
    const list = c.inMonth ? (byDate[c.date] || []) : [];
    const cls = [c.inMonth ? '' : 'out', c.weekend ? 'weekend' : '', c.date === todayStr ? 'today' : '', selectedDate === c.date ? 'selected' : '', list.length ? 'has-abs' : ''].filter(Boolean).join(' ');
    const dots = list.slice(0, 3).map((it) => `<i class="abs-dot ${statusOf(it).cls}"></i>`).join('');
    return `<button type="button" class="cal-cell ${cls}" ${c.inMonth ? `data-action="abs-day" data-date="${c.date}"` : 'disabled'} title="${e(list.map((it) => `${it.course} · ${t(statusOf(it).key)}`).join('\n'))}">
      <span class="cal-day">${c.day}</span>
      <span class="cal-dots">${dots}${list.length > 3 ? `<em>+${list.length - 3}</em>` : ''}</span>
    </button>`;
  }).join('');

  const listHtml = processing && !items.length
    ? `<div class="loading-block"><span class="spinner"></span> ${e(t('absences.loading'))}</div>`
    : entry && entry.error && !items.length
      ? emptyState('wifi-off', t('absences.offline_missing'), entry.error)
      : !items.length
        ? emptyState('check-circle', t('absences.none'), t('absences.none_sub'))
        : !shown.length
          ? emptyState('calendar', t('absences.no_day'))
          : shown.map((it) => {
            const st = statusOf(it);
            const d = U.parseDate(it.date);
            return `<div class="abs-row">
              <div class="abs-date"><b>${d ? d.getDate() : ''}</b><span>${d ? U.fmtDate(d, 'month') : ''}</span></div>
              <div class="abs-info">
                <div class="list-title">${e(it.course)}</div>
                <div class="list-sub">${e(it.statusLabel || '')}${it.order ? ` · ${e(t('common.period', { n: it.order }))}` : ''}${it.startTime ? ` · ${e(it.startTime)}` : ''}</div>
              </div>
              <span class="chip chip-${st.cls} dot">${e(t(st.key))}</span>
            </div>`;
          }).join('');

  const recent = (data.absencesRecent || []).map((a) => `
    <div class="recent-abs-row">
      <span class="ra-dot"></span>
      <div class="ra-main"><b>${e(a.course)}</b><span>${e(a.type || '')}</span></div>
      <span class="ra-date">${a.date ? e(U.fmtDate(a.date, 'short')) : ''}</span>
    </div>`).join('');

  return `
  <div class="page-stack">
    <div class="abs-stats">
      ${statCards}
      <div class="abs-stat tile-mint">
        <span class="stat-ic">${icon('award')}</span>
        <div><b class="abs-behaviour">${e(abs.behaviour || '—')}</b><span>${e(t('absences.behaviour'))}</span></div>
      </div>
    </div>

    <div class="grid abs-grid">
      <section class="card span-7">
        <div class="card-head abs-cal-head">
          <h3 class="card-title">${e(t('absences.calendar'))}</h3>
          <div class="month-nav">
            <button type="button" class="icon-btn" data-action="abs-month" data-year="${prev[0]}" data-month="${prev[1]}" title="${e(t('schedule.prev'))}">${icon('chevron-left')}</button>
            <b class="month-label">${e(U.monthLabel(year, month))}</b>
            <button type="button" class="icon-btn" data-action="abs-month" data-year="${next[0]}" data-month="${next[1]}" title="${e(t('schedule.next'))}">${icon('chevron-right')}</button>
            <button type="button" class="btn btn-soft btn-sm" data-action="abs-month" data-year="${now.getFullYear()}" data-month="${now.getMonth() + 1}">${e(t('common.today'))}</button>
          </div>
        </div>
        <div class="cal-weekdays">
          ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<span>${e(new Intl.DateTimeFormat(locale(), { weekday: 'short' }).format(U.addDays(U.mondayOf(new Date()), i)).replace('.', ''))}</span>`).join('')}
        </div>
        <div class="cal-grid">${cellsHtml}</div>
        <div class="cal-legend">
          <span><i class="abs-dot info"></i>${e(t('absences.type.justified'))}</span>
          <span><i class="abs-dot danger"></i>${e(t('absences.type.unjustified'))}</span>
          <span><i class="abs-dot amber"></i>${e(t('absences.type.nonjustified'))}</span>
        </div>
      </section>

      <section class="card span-5 abs-list-card">
        <div class="card-head">
          <h3 class="card-title">${selectedDate ? e(t('absences.selected_day', { date: U.fmtDate(selectedDate, 'day') })) : e(t('absences.in_month', { month: U.monthLabel(year, month) }))}</h3>
          ${selectedDate ? `<button type="button" class="link-btn" data-action="abs-day-clear">${e(t('common.all'))}</button>` : ''}
        </div>
        ${processing && !items.length ? '' : `<div class="abs-list">${listHtml}</div>`}
        ${entry && entry.cached ? `<div class="card-foot muted small">${icon('layers')} ${e(t('common.cached'))}</div>` : ''}
      </section>
    </div>

    <section class="card">
      ${sectionHead(t('absences.recent'), '', '')}
      ${recent ? `<div class="recent-abs">${recent}</div>` : emptyState('absences', t('absences.none'))}
    </section>
  </div>`;
}

// Exams
function mergedExams(data) {
  const map = new Map();
  for (const x of (data.exams || [])) {
    map.set(`${x.course}|${x.type}|${x.date}`, { ...x });
  }
  for (const x of (data.assessmentsDashboard || [])) {
    const key = `${x.course}|${x.type}|${x.date}`;
    if (!map.has(key)) map.set(key, { ...x, description: '', teacher: '' });
  }
  return [...map.values()].filter((x) => x.date);
}

function examCard(x, past = false) {
  const d = U.parseDate(x.date);
  const days = U.daysUntil(x.date);
  const urgent = !past && days !== null && days <= 2;
  const dateBadge = d ? `<div class="date-badge lg ${urgent ? 'urgent' : ''}"><b>${d.getDate()}</b><span>${e(U.fmtDate(d, 'month'))}</span><em>${e(U.fmtWeekdayShort(d))}</em></div>` : '';
  const meta = [];
  if (x.start) meta.push(`${icon('clock')} ${e(U.fmtTimeRange(x.start, x.end))}`);
  if (x.order) meta.push(e(t('common.period', { n: x.order })));
  if (x.teacher) meta.push(`${icon('user')} ${e(x.teacher)}`);
  if (x.group) meta.push(`${icon('users')} ${e(x.group)}`);
  return `
  <article class="exam-card ${past ? 'past' : ''} ${urgent ? 'urgent' : ''}">
    ${dateBadge}
    <div class="exam-body">
      <div class="exam-top">
        <h3>${e(x.course)}</h3>
        <span class="chip chip-soft">${e(x.type || t('exams.assessment'))}</span>
      </div>
      <div class="exam-meta">${meta.join('<span class="sep">·</span>')}</div>
      ${x.description ? `<p class="exam-desc">${e(x.description)}</p>` : ''}
    </div>
    <div class="exam-side">
      ${past ? `<span class="chip chip-ghost">${e(t('exams.past_label'))}</span>` : `<span class="chip ${urgent ? 'chip-accent' : 'chip-soft'}">${e(U.examWhen(x.date))}</span>`}
    </div>
  </article>`;
}

export function renderExams(app) {
  const data = app.state.data;
  const todayStr = U.localDateStr(new Date());
  const all = mergedExams(data);
  const upcoming = all.filter((x) => (x.day || String(x.date).slice(0, 10)) >= todayStr)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const past = all.filter((x) => (x.day || String(x.date).slice(0, 10)) < todayStr)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const showPast = !!app.ui.showPastExams;

  return `
  <div class="page-stack">
    <div class="page-head slim">
      <div>
        <div class="eyebrow">${icon('exams')} ${e(t('exams.upcoming'))}</div>
        <h1 class="page-h">${e(t('exams.title'))}</h1>
      </div>
      <div class="head-chips">
        <span class="chip chip-accent">${icon('calendar')} ${upcoming.length} ${e(t('exams.upcoming').toLowerCase())}</span>
      </div>
    </div>
    ${upcoming.length
      ? `<div class="exam-list">${upcoming.map((x) => examCard(x, false)).join('')}</div>`
      : `<div class="card">${emptyState('coffee', t('exams.none'), t('exams.none_sub'))}</div>`}
    ${past.length ? `
      <div class="past-block">
        <button type="button" class="btn btn-ghost" data-action="toggle-past-exams">
          ${icon(showPast ? 'chevron-up' : 'chevron-down')} ${e(showPast ? t('exams.hide_past') : t('exams.show_past', { n: past.length }))}
        </button>
        ${showPast ? `<div class="exam-list past-list">${past.map((x) => examCard(x, true)).join('')}</div>` : ''}
      </div>` : ''}
  </div>`;
}
