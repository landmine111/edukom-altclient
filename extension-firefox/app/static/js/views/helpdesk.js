// Help desk page — school support tickets (read + create) and FAQ from Edukom.
import { t } from '../i18n.js';
import { icon } from '../icons.js';
import * as U from '../util.js';
import { e, emptyState } from './common.js';

const STATUS_CLS = { 1: 'chip-accent', 2: 'chip-warn', 3: 'chip-mint', 4: 'chip-ghost' };
const TYPE_ICON = { 1: 'help', 2: 'alert', 3: 'sparkle' };

function typeLabel(n) {
  const k = `helpdesk.type_${n}`;
  const s = t(k);
  return s === k ? t('helpdesk.type_1') : s;
}

function statusChip(status) {
  const s = Number(status) || 1;
  return `<span class="chip ${STATUS_CLS[s] || 'chip-ghost'} tiny">${e(t(`helpdesk.status_${s}`) === `helpdesk.status_${s}` ? t('helpdesk.status_1') : t(`helpdesk.status_${s}`))}</span>`;
}

function attachmentsHtml(list) {
  if (!list || !list.length) return '';
  return `<div class="att-list">${list.map((a) => {
    const url = U.fileUrl(a.url || '');
    const label = `${icon('paperclip')} ${e(a.name || t('helpdesk.attachments'))}`;
    return url
      ? `<a class="att-chip" href="${e(url)}" target="_blank" rel="noopener">${label} ${icon('external', 'ic-xs')}</a>`
      : `<span class="att-chip">${label}</span>`;
  }).join('')}</div>`;
}

function cachedChip(h) {
  if (!h.cached) return '';
  const when = h.fetchedAt ? ` · ${U.fmtDate(h.fetchedAt, 'datetime')}` : '';
  return `<span class="chip chip-warn tiny">${icon('layers')} ${e(t('helpdesk.cached'))}${e(when)}</span>`;
}

function offlineNote(h) {
  if (!h.offline && !h.error) return '';
  return `<div class="alert alert-warn">${icon('wifi-off')}<div><span>${e(h.offline ? t('helpdesk.offline') : (h.error || t('helpdesk.error')))}</span></div></div>`;
}

// ------------------------------------------------------------- new ticket
function renderForm(app, h) {
  const type = Number(h.formType) || 1;
  return `<section class="card help-form">
    <div class="help-form-head">
      <h3>${e(t('helpdesk.new_title'))}</h3>
      <button type="button" class="icon-btn" data-action="help-form-close" title="${e(t('helpdesk.cancel'))}">${icon('x')}</button>
    </div>
    <form class="help-form-grid" data-form="help-new" autocomplete="off">
      <div class="help-field">
        <span class="help-label">${e(t('helpdesk.type'))}</span>
        <div class="segmented help-type-seg" role="group" aria-label="${e(t('helpdesk.type'))}">
          ${[1, 2, 3].map((n) => `<button type="button" class="seg ${type === n ? 'active' : ''}" data-action="help-type" data-type="${n}" aria-pressed="${type === n}">${e(typeLabel(n))}</button>`).join('')}
        </div>
      </div>
      <label class="help-field">
        <span class="help-label">${e(t('helpdesk.form_title'))}</span>
        <input class="help-input" type="text" maxlength="200" data-input="help-title" value="${e(h.formTitle || '')}" placeholder="${e(t('helpdesk.form_title_ph'))}">
      </label>
      <label class="help-field">
        <span class="help-label">${e(t('helpdesk.form_context'))}</span>
        <textarea class="help-input" rows="5" maxlength="5000" data-input="help-context" placeholder="${e(t('helpdesk.form_context_ph'))}">${e(h.formContext || '')}</textarea>
      </label>
      <div class="help-field">
        <span class="help-label">${e(t('helpdesk.attachments'))}</span>
        <div class="help-files">
          <label class="btn btn-soft btn-sm help-file-btn">${icon('paperclip')} ${e(t('helpdesk.files_add'))}
            <input type="file" data-input="help-files" multiple accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.xls,.xlsx" hidden>
          </label>
          ${(h.formFiles || []).map((f, i) => `<span class="att-chip help-file-chip">${icon('paperclip')} ${e(f.name)}<button type="button" class="att-x" data-action="help-file-remove" data-index="${i}" aria-label="${e(t('helpdesk.files_remove'))}" title="${e(t('helpdesk.files_remove'))}">${icon('x', 'ic-xs')}</button></span>`).join('')}
        </div>
        <small class="muted tiny">${e(t('helpdesk.files_hint'))}</small>
      </div>
      ${h.formError ? `<div class="alert alert-error" role="alert">${icon('alert')}<div><span>${e(h.formError)}</span></div></div>` : ''}
      <div class="help-form-actions">
        <button type="button" class="btn btn-ghost" data-action="help-form-close">${e(t('helpdesk.cancel'))}</button>
        <button type="submit" class="btn btn-primary" ${h.submitting ? 'disabled' : ''}>${h.submitting ? `<span class="spinner light"></span> ${e(t('helpdesk.sending'))}` : `${icon('send')} ${e(t('helpdesk.send'))}`}</button>
      </div>
    </form>
  </section>`;
}

// ------------------------------------------------------------- ticket detail
function renderMessages(app, h) {
  if (h.messagesLoading && !h.messages.length) {
    return `<div class="loading-caption"><span class="spinner"></span> ${e(t('helpdesk.loading'))}</div>`;
  }
  if (h.messagesError && !h.messages.length) {
    return `<div class="muted small">${e(h.messagesError)}</div>`;
  }
  if (!h.messages.length) {
    return `<div class="help-empty-msg muted small">${icon('messages')} ${e(t('helpdesk.no_messages'))}</div>`;
  }
  const fallbackName = (h.problem && h.problem.userFullName) || '';
  let html = '';
  let lastDay = '';
  for (const m of h.messages) {
    const d = U.parseDate(m.sentAt);
    const ds = d ? U.localDateStr(d) : '';
    if (ds && ds !== lastDay) {
      html += `<div class="msg-day"><span>${e(U.fmtDate(d, 'medium'))}</span></div>`;
      lastDay = ds;
    }
    const mine = !!m.mine;
    const who = m.sender || fallbackName || t('helpdesk.title');
    const initial = U.initials(who);
    const fileHref = m.fileUrl ? U.fileUrl(m.fileUrl) : '';
    const fileBlock = (m.messageType === 2 || m.fileUrl)
      ? (fileHref
        ? `<a class="msg-file" href="${e(fileHref)}" target="_blank" rel="noopener">${icon('paperclip')} <span>${e(m.fileName || t('helpdesk.attachments'))}</span></a>`
        : `<div class="msg-file">${icon('paperclip')} <span>${e(m.fileName || t('helpdesk.attachments'))}</span></div>`)
      : '';
    html += `<div class="msg-row ${mine ? 'mine' : 'theirs'}">
      ${mine ? '' : `<span class="avatar sm ${U.avatarClass(who)}"><span>${e(initial)}</span></span>`}
      <div class="msg-col">
        ${mine ? '' : `<div class="msg-sender">${e(who)}</div>`}
        <div class="msg-bubble ${fileBlock ? 'has-file' : ''}">
          ${fileBlock}
          ${m.content ? `<div class="msg-text">${e(m.content)}</div>` : ''}
        </div>
        <div class="msg-meta">${d ? e(U.fmtTime(d)) : ''}${mine ? ` · ${e(t('messages.you'))}` : ''}</div>
      </div>
    </div>`;
  }
  return html;
}

function renderDetail(app, h) {
  const p = h.problem;
  const back = `<button type="button" class="btn btn-ghost btn-sm help-back" data-action="help-back">${icon('arrow-left')} ${e(t('helpdesk.back'))}</button>`;
  if (h.problemLoading && !p) {
    return `<section class="card help-ticket-head">${back}<div class="loading-caption"><span class="spinner"></span> ${e(t('helpdesk.loading'))}</div></section>`;
  }
  if (!p) {
    return `<section class="card help-ticket-head">${back}<div class="alert alert-error">${icon('alert')}<div><span>${e(h.problemError || t('helpdesk.error'))}</span></div></div>
      <button type="button" class="btn btn-soft btn-sm" data-action="help-open" data-id="${e(h.selectedId)}">${icon('refresh')} ${e(t('common.retry'))}</button></section>`;
  }
  const type = Number(p.type) || 1;
  const atts = attachmentsHtml(p.attachments);
  return `<div class="help-detail">
    <section class="card help-ticket-head">
      ${back}
      <div class="help-ticket-title-row">
        <h3>${e(p.title || `#${p.id}`)}</h3>
        ${statusChip(p.status)}
      </div>
      <div class="help-ticket-meta">
        <span class="chip chip-ghost tiny">${icon(TYPE_ICON[type] || 'help')} ${e(typeLabel(type))}</span>
        ${p.dateReceived ? `<span class="muted small">${icon('clock')} ${e(U.fmtDate(p.dateReceived, 'datetime'))}</span>` : ''}
      </div>
      ${p.context ? `<div class="help-context">${e(p.context)}</div>` : ''}
      ${atts}
      ${p.resolution ? `<div class="help-resolution"><b>${e(t('helpdesk.resolution'))}</b><p>${e(p.resolution)}</p></div>` : ''}
    </section>
    <section class="card help-thread-card">
      <div class="card-head"><h3 class="card-title">${e(t('helpdesk.messages'))}</h3>${cachedChip(h)}</div>
      ${h.offline || h.error ? offlineNote(h) : ''}
      <div class="help-thread">${renderMessages(app, h)}</div>
      ${(app.state && app.state.config && (app.state.config.realtime_enabled !== false || app.state.config.extension === true)) ? `<form class="help-reply" data-form="help-reply" autocomplete="off">
        <textarea class="help-input help-reply-input" rows="2" maxlength="4000" data-input="help-reply" placeholder="${e(t('helpdesk.reply_ph'))}" ${h.replying ? 'disabled' : ''}>${e(h.replyDraft || '')}</textarea>
        ${h.replyError ? `<div class="alert alert-error" role="alert">${icon('alert')}<div><span>${e(h.replyError)}</span></div></div>` : ''}
        <div class="help-reply-actions">
          <span class="muted tiny help-reply-hint">${icon('info')} ${e(t('helpdesk.reply_hint'))}</span>
          <button type="submit" class="btn btn-primary btn-sm" ${h.replying ? 'disabled' : ''}>${h.replying ? `<span class="spinner light"></span> ${e(t('helpdesk.reply_sending'))}` : `${icon('send')} ${e(t('helpdesk.reply_send'))}`}</button>
        </div>
      </form>` : `<div class="help-thread-note">${icon('info')} <span>${e(t('helpdesk.reply_unavailable'))}</span></div>`}
    </section>
  </div>`;
}

// ------------------------------------------------------------- problems list
function renderProblems(app, h) {
  if (h.formOpen) return renderForm(app, h);
  if (h.selectedId != null) return renderDetail(app, h);

  const toolbar = `<div class="help-toolbar">
    <span class="muted small">${e(t('helpdesk.no_problems_sub'))}</span>
    <button type="button" class="btn btn-primary btn-sm" data-action="help-new">${icon('plus')} ${e(t('helpdesk.new'))}</button>
  </div>`;

  let body = '';
  if (h.loading && !h.items) {
    body = `<div class="help-list">${Array.from({ length: 3 }, () => `<div class="skeleton sk-card help-ticket-skel"></div>`).join('')}</div>`;
  } else if (h.error && !h.items) {
    body = `<div class="card">${emptyState('wifi-off', t('helpdesk.error'), h.offline ? t('helpdesk.offline') : h.error, `<button type="button" class="btn btn-soft btn-sm" data-action="help-refresh">${icon('refresh')} ${e(t('common.retry'))}</button>`)}</div>`;
  } else if (!h.items || !h.items.length) {
    body = `<div class="card">${emptyState('help', t('helpdesk.no_problems'), t('helpdesk.no_problems_sub'), `<button type="button" class="btn btn-primary btn-sm" data-action="help-new">${icon('plus')} ${e(t('helpdesk.new'))}</button>`)}</div>`;
  } else {
    const items = h.items.map((it) => {
      const type = Number(it.type) || 1;
      const when = it.lastActivity || it.dateReceived;
      const unread = Number(it.unread) || 0;
      return `<button type="button" class="ticket-card" data-action="help-open" data-id="${e(it.id)}">
        <span class="ticket-ic type-${type}">${icon(TYPE_ICON[type] || 'help')}</span>
        <span class="ticket-main">
          <span class="ticket-title">${e(it.title || `#${it.id}`)}</span>
          <span class="ticket-meta">${e(typeLabel(type))}${when ? ` · ${e(U.fmtDate(when, 'datetime'))}` : ''}${it.messageNumber ? ` · ${e(String(it.messageNumber))} ${e(t('helpdesk.messages'))}` : ''}</span>
        </span>
        <span class="ticket-side">
          ${unread > 0 ? `<span class="chip chip-accent tiny">${e(t('helpdesk.unread', { n: unread }))}</span>` : ''}
          ${statusChip(it.status)}
        </span>
      </button>`;
    }).join('');
    body = `${offlineNote(h)}<div class="help-list">${items}</div>`;
  }
  return `${toolbar}${body}`;
}

// ------------------------------------------------------------------- FAQ
function renderFaq(app, h) {
  const q = String(h.faqQuery || '').trim().toLowerCase();
  const all = Array.isArray(h.faq) ? h.faq : [];
  const list = q ? all.filter((f) => (f.question || '').toLowerCase().includes(q) || (f.answer || '').toLowerCase().includes(q)) : all;
  const search = `<div class="help-toolbar">
    <label class="help-search">${icon('search')}<input type="search" data-input="help-faq-search" value="${e(h.faqQuery || '')}" placeholder="${e(t('helpdesk.faq_search'))}" aria-label="${e(t('helpdesk.faq_search'))}"></label>
  </div>`;
  let body = '';
  if (h.faqLoading && !h.faq) {
    body = `<div class="faq-list">${Array.from({ length: 4 }, () => `<div class="skeleton sk-card help-faq-skel"></div>`).join('')}</div>`;
  } else if (h.faqError && !h.faq) {
    body = `<div class="card">${emptyState('wifi-off', t('helpdesk.error'), h.faqOffline ? t('helpdesk.offline') : h.faqError, `<button type="button" class="btn btn-soft btn-sm" data-action="help-refresh">${icon('refresh')} ${e(t('common.retry'))}</button>`)}</div>`;
  } else if (!list.length) {
    body = `<div class="card">${emptyState('help', q ? t('helpdesk.no_faq_search') : t('helpdesk.no_faq'))}</div>`;
  } else {
    body = `${(h.faqOffline || h.faqError) ? `<div class="alert alert-warn">${icon('wifi-off')}<div><span>${e(h.faqOffline ? t('helpdesk.offline') : h.faqError)}</span></div></div>` : ''}
      <div class="faq-list">${list.map((f, i) => `<details class="faq-item"${(!q && i === 0 && all.length <= 2) ? ' open' : ''}>
        <summary><span>${e(f.question)}</span></summary>
        <div class="faq-answer">${e(f.answer || '')}</div>
        ${f.attachments && f.attachments.length ? `<div class="faq-meta">${attachmentsHtml(f.attachments)}</div>` : ''}
      </details>`).join('')}</div>`;
  }
  return `${search}${body}`;
}

export function renderHelpdesk(app) {
  const h = app.help;
  const tab = h.tab === 'faq' ? 'faq' : 'problems';
  const busy = tab === 'faq' ? (h.faqLoading && !h.faq) : (h.loading && !h.items) || (h.selectedId != null && h.problemLoading && !h.problem);
  const cacheInfo = tab === 'faq' ? { cached: h.faqCached, fetchedAt: h.faqFetchedAt } : { cached: h.cached, fetchedAt: h.fetchedAt };
  const countP = Array.isArray(h.items) ? ` (${h.items.length})` : '';
  const countF = Array.isArray(h.faq) ? ` (${h.faq.length})` : '';
  return `
  <div class="page-stack">
    <div class="card help-head">
      <div>
        <div class="eyebrow">${icon('help')} ${e(t('helpdesk.eyebrow'))}</div>
        <h2 class="help-h">${e(t('helpdesk.title'))}</h2>
      </div>
      <div class="help-head-actions">
        ${cachedChip(cacheInfo)}
        <button type="button" class="btn btn-soft btn-sm" data-action="help-refresh" ${busy || h.submitting ? 'disabled' : ''}>${icon('refresh', busy ? 'spin' : '')} ${e(t('helpdesk.refresh'))}</button>
      </div>
    </div>
    <div class="segmented help-tabs" role="tablist" aria-label="${e(t('helpdesk.title'))}">
      <button type="button" class="seg ${tab === 'problems' ? 'active' : ''}" data-action="help-tab" data-tab="problems" role="tab" aria-selected="${tab === 'problems'}">${e(t('helpdesk.tab_problems'))}${e(countP)}</button>
      <button type="button" class="seg ${tab === 'faq' ? 'active' : ''}" data-action="help-tab" data-tab="faq" role="tab" aria-selected="${tab === 'faq'}">${e(t('helpdesk.tab_faq'))}${e(countF)}</button>
    </div>
    ${tab === 'faq' ? renderFaq(app, h) : renderProblems(app, h)}
  </div>`;
}
