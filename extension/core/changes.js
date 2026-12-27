// Compares sync snapshots to report new grades, messages, exams and other changes.

function pad2(v) { return String(v).padStart(2, '0'); }
function localDay(d = new Date()) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }

function isRecentDay(value, days = 7) {
  if (!value) return true;
  const s = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return true;
  const d = new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  return localDay(d) >= localDay(cutoff);
}

const gradeKey = (g) => [g && g.course || '', g && g.label || '', g && g.date || '', g && g.assessmentType || ''].join('\u0001');
const absenceKey = (a) => [a && a.course || '', a && a.type || '', a && a.date || ''].join('\u0001');
const examKey = (e) => [e && e.course || '', e && e.type || '', e && e.date || ''].join('\u0001');
const messageKey = (m) => [m && m.sentAt || '', m && m.content || '', m && m.senderId || ''].join('\u0001');

export function detectChanges(prev, next, ctx = {}) {
  const myId = String(ctx.userId || '');
  const out = [];
  const has = (k) => Object.prototype.hasOwnProperty.call(next, k);
  const prevHas = (k) => Object.prototype.hasOwnProperty.call(prev, k) && prev[k] !== null && prev[k] !== undefined;

  if (has('grades_recent') && prevHas('grades_recent')) {
    const oldKeys = new Set((prev.grades_recent || []).map(gradeKey));
    const fresh = (next.grades_recent || []).filter((g) => !oldKeys.has(gradeKey(g)));
    for (const g of fresh.slice(0, 6)) {
      out.push({
        kind: 'grade', title: String(g.course || ''),
        detail: `${g.label || ''} · ${g.assessmentType || ''}`.replace(/^ · | · $/g, ''),
        data: { course: g.course, label: g.label, value: g.value, assessmentType: g.assessmentType, date: g.date },
      });
    }
  }

    let recentDelta = [];
  if (has('absences_recent') && prevHas('absences_recent')) {
    const oldAbs = new Set((prev.absences_recent || []).map(absenceKey));
    recentDelta = (next.absences_recent || []).filter((a) => !oldAbs.has(absenceKey(a)) && isRecentDay(a.date));
  }
  let addedRecent = false;
  for (const a of recentDelta.slice(0, 3)) {
    addedRecent = true;
    out.push({
      kind: 'absence', title: String(a.course || ''), detail: String(a.type || ''),
      data: { course: a.course, type: a.type, date: a.date },
    });
  }
  const oldStats = prev.absences_stats;
  const newStats = next.absences_stats;
  if (!addedRecent && oldStats && newStats && typeof oldStats === 'object' && typeof newStats === 'object'
      && (oldStats.total || 0) !== (newStats.total || 0)) {
    const dj = (newStats.justified || 0) - (oldStats.justified || 0);
    const du = (newStats.unjustified || 0) - (oldStats.unjustified || 0);
    const dn = (newStats.nonJustified || 0) - (oldStats.nonJustified || 0);
    if (dj || du || dn) {
      const bits = [];
      if (dj) bits.push(`${dj > 0 ? '+' : ''}${dj} justified`);
      if (du) bits.push(`${du > 0 ? '+' : ''}${du} unjustified`);
      if (dn) bits.push(`${dn > 0 ? '+' : ''}${dn} non-justified`);
      out.push({ kind: 'absence', title: '', detail: bits.join(', '), data: { justified: dj, unjustified: du, nonJustified: dn } });
    }
  }

    if (has('exams') && prevHas('exams')) {
    const oldExams = new Set((prev.exams || []).map(examKey));
    for (const e of next.exams || []) {
      if (!oldExams.has(examKey(e))) {
        out.push({
          kind: 'exam', title: String(e.course || ''), detail: String(e.type || ''),
          data: { course: e.course, type: e.type, date: e.date, name: e.name },
        });
      }
    }
  }

    if (has('conversations') && prevHas('conversations')) {
    const oldConvs = {};
    for (const c of prev.conversations || []) if (c && typeof c === 'object') oldConvs[String(c.conversationId)] = c;
    for (const c of next.conversations || []) {
      if (!c || typeof c !== 'object') continue;
      const cid = String(c.conversationId);
      const old = oldConvs[cid];
      const lm = c.lastMessage || {};
      const oldLm = (old && old.lastMessage) || {};
      const sender = String(lm.senderId || '');
      let changed = !old || messageKey(lm) !== messageKey(oldLm);
      if (!changed && c.unread && !(old && old.unread)) changed = true;
      if (!changed) continue;
      if (sender && myId && sender === myId) continue;
      let preview = String(lm.content || '').trim();
      if (preview.length > 90) preview = preview.slice(0, 87) + '…';
      out.push({
        kind: 'message', title: String(c.name || 'Razgovor'), detail: preview,
        data: { conversationId: c.conversationId, name: c.name, preview, sentAt: lm.sentAt },
      });
    }
  }

    if (has('announcements_active') && prevHas('announcements_active')) {
    const oldItems = (prev.announcements_active && prev.announcements_active.items) || [];
    const oldIds = new Set(oldItems.filter((i) => i && typeof i === 'object').map((i) => `${i.id}\u0001${i.title}`));
    let annCount = 0;
    for (const a of (next.announcements_active && next.announcements_active.items) || []) {
      if (!a || typeof a !== 'object') continue;
      const ident = `${a.id}\u0001${a.title}`;
      if (!oldIds.has(ident)) {
        out.push({ kind: 'announcement', title: String(a.title || ''), detail: '', data: { id: a.id, title: a.title } });
        annCount++;
        if (annCount >= 3) break;
      }
    }
  }

    if (has('literature') && prevHas('literature')) {
    const oldTitles = new Set((prev.literature || []).filter((x) => x && typeof x === 'object').map((x) => String(x.title || '')));
    for (const lit of next.literature || []) {
      if (!lit || typeof lit !== 'object') continue;
      if (!oldTitles.has(String(lit.title || ''))) {
        out.push({ kind: 'literature', title: String(lit.title || ''), detail: String(lit.course || ''), data: { title: lit.title, course: lit.course } });
        break;
      }
    }
  }
  return out;
}
