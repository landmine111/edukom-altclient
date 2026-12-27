// Messages page — conversation list + cached/live thread + composer.
import { t, locale } from '../i18n.js';
import { icon } from '../icons.js';
import * as U from '../util.js';
import { e, avatar, emptyState } from './common.js';

function dayLabel(iso) {
  const d = U.parseDate(iso);
  if (!d) return '';
  const today = U.localDateStr(new Date());
  const ds = U.localDateStr(d);
  if (ds === today) return t('common.today');
  const y = U.localDateStr(U.addDays(new Date(), -1));
  if (ds === y) return t('common.yesterday');
  return U.fmtDate(d, 'medium');
}

function renderThread(app, selected, myId) {
  const selId = selected ? String(selected.conversationId) : null;
  if (!selected) {
    return `<div class="thread-pane thread-empty">${emptyState('messages', t('messages.no_thread'), t('messages.no_thread_sub'))}</div>`;
  }
  const th = app.thread && String(app.thread.id) === selId ? app.thread : null;
  const messages = (th && th.messages) || [];
  const pending = (app.outbox || []).filter((o) => String(o.convId) === selId);
  const loading = !th || (th.loading && !messages.length && !pending.length);
  let body = '';

  if (loading) {
    body = `<div class="thread-loading">
      <div class="skeleton sk-bubble left"></div>
      <div class="skeleton sk-bubble right"></div>
      <div class="skeleton sk-bubble left short"></div>
      <div class="loading-caption"><span class="spinner"></span> ${e(t('messages.loading'))}</div>
      <div class="skeleton sk-bubble right short"></div>
    </div>`;
  } else if (th && th.error && !messages.length && !pending.length) {
    const msg = th.errorCode === 'not_cached' ? t('messages.not_cached') : (th.errorCode === 'offline' ? t('messages.not_cached') : (t(`err.${th.errorCode}`) !== `err.${th.errorCode}` ? t(`err.${th.errorCode}`) : (th.error || t('messages.error_load'))));
    body = `<div class="thread-error">${emptyState(th.errorCode === 'not_cached' || th.errorCode === 'offline' ? 'wifi-off' : 'alert', t('messages.error_load'), msg, `<button class="btn btn-soft btn-sm" data-action="refresh-thread" data-id="${e(selId)}">${icon('refresh')} ${e(t('common.retry'))}</button>`)}</div>`;
  } else if (!messages.length && !pending.length) {
    body = `<div class="thread-error">${emptyState('messages', t('messages.empty_thread'))}</div>`;
  } else {
    let html = '';
    let lastDay = '';
    if (th && th.cached) {
      html += `<div class="thread-cached">${icon('layers')} ${e(t('messages.offline_cached', { time: U.fmtDate(th.fetchedAt, 'datetime') }))}</div>`;
    }
    for (const m of messages) {
      const d = U.parseDate(m.sentAt);
      const ds = d ? U.localDateStr(d) : '';
      if (ds && ds !== lastDay) {
        html += `<div class="msg-day"><span>${e(dayLabel(m.sentAt))}</span></div>`;
        lastDay = ds;
      }
      const mine = !!m.mine;
      const initial = U.initials(m.sender || selected.name);
      const fileHref = m.fileUrl ? U.fileUrl(m.fileUrl) : '';
      const fileLabel = m.fileName || t('messages.attachment');
      const fileBlock = (m.messageType === 2 || m.fileUrl)
        ? (fileHref
          ? `<a class="msg-file" href="${e(fileHref)}" target="_blank" rel="noopener">${icon('paperclip')} <span>${e(fileLabel)}</span></a>`
          : `<div class="msg-file">${icon('paperclip')} <span>${e(fileLabel)}</span></div>`)
        : '';
      html += `<div class="msg-row ${mine ? 'mine' : 'theirs'}">
        ${mine ? '' : `<span class="avatar sm ${U.avatarClass(m.sender || selected.name)}"><span>${e(initial)}</span></span>`}
        <div class="msg-col">
          ${mine ? '' : `<div class="msg-sender">${e(m.sender || selected.name)}</div>`}
          <div class="msg-bubble ${fileBlock ? 'has-file' : ''}">
            ${fileBlock}
            ${m.content ? `<div class="msg-text">${e(m.content)}</div>` : ''}
          </div>
          <div class="msg-meta">${d ? e(U.fmtTime(d)) : ''}${mine ? ` · ${e(t('messages.you'))}` : ''}</div>
        </div>
      </div>`;
    }
    for (const o of pending) {
      const sending = app.sendingOutboxId === o.id;
      html += `<div class="msg-row mine pending ${sending ? 'sending' : ''}">
        <div class="msg-col">
          <div class="msg-bubble"><div class="msg-text">${e(o.content)}</div></div>
          <div class="msg-meta outbox-meta">${icon(sending ? 'refresh' : 'clock', sending ? 'spin' : '')} ${e(t(sending ? 'messages.sending_label' : 'messages.pending_label'))}</div>
        </div>
      </div>`;
    }
    body = html;
  }

  const draft = (app.ui.drafts && app.ui.drafts[selId]) || '';
  const offline = !app.state.authenticated || (app.state.lastSync && app.state.lastSync.status === 'offline');
  const disabled = !!app.sendingMessage;

  return `
  <div class="thread-pane">
    <div class="thread-head">
      <button type="button" class="icon-btn only-mobile" data-action="close-thread" title="${e(t('messages.back'))}">${icon('arrow-left')}</button>
      ${avatar(selected.name, selected.picture, 'sm')}
      <div class="thread-who">
        <b>${e(selected.name)}</b>
        <span>${e((selected.roles || []).map(U.roleLabel).join(', ') || t('messages.teacher'))}</span>
      </div>
      <button type="button" class="icon-btn" data-action="refresh-thread" data-id="${e(selId)}" title="${e(t('messages.refresh'))}">${icon('refresh', th && th.loading ? 'spin' : '')}</button>
    </div>
    <div class="thread-body" id="thread-body">${body}</div>
    <form class="composer" data-form="send-message" data-conv="${e(selId)}" autocomplete="off">
      <textarea id="composer-input" data-input="composer" data-conv="${e(selId)}" rows="1" maxlength="4000" placeholder="${e(t('messages.placeholder'))}" ${disabled ? 'disabled' : ''}>${e(draft)}</textarea>
      <button type="submit" class="send-btn" ${disabled ? 'disabled' : ''} title="${e(t('messages.send_hint'))}">${disabled ? '<span class="spinner light"></span>' : icon('send')}</button>
    </form>
    <div class="composer-hint">${offline ? `${icon('wifi-off')} ${e(t('messages.offline_hint'))}` : e(t('messages.send_hint'))}</div>
  </div>`;
}

export function renderMessages(app) {
  const data = app.state.data || {};
  const profile = data.profile || {};
  const myId = profile.id || (app.state.claims && app.state.claims.nameid) || '';
  const all = (data.messages && data.messages.conversations) || [];
  const q = (app.ui.convSearch || '').trim().toLowerCase();
  const filtered = q
    ? all.filter((c) => (c.name || '').toLowerCase().includes(q) || String(c.lastMessage?.content || '').toLowerCase().includes(q))
    : all;
  const selectedId = app.ui.selectedConv != null ? String(app.ui.selectedConv) : null;
  const selected = all.find((c) => String(c.conversationId) === selectedId) || null;

  const listHtml = !all.length
    ? emptyState('messages', t('messages.no_convs'), t('messages.no_convs_sub'))
    : !filtered.length
      ? emptyState('search', t('messages.no_search'))
      : filtered.map((c) => {
        const lm = c.lastMessage || {};
        const mineLast = lm.senderId && String(lm.senderId) === String(myId);
        const preview = lm.content ? `${mineLast ? e(t('messages.you')) + ': ' : ''}${e(U.truncate(lm.content, 70))}` : '';
        return `<button type="button" class="conv-item ${String(c.conversationId) === selectedId ? 'active' : ''} ${c.unread ? 'unread' : ''}" data-action="select-conv" data-id="${e(c.conversationId)}">
          ${avatar(c.name, c.picture, 'md')}
          <div class="conv-main">
            <div class="conv-top"><b class="conv-name">${e(c.name)}</b><span class="conv-time">${lm.sentAt ? e(U.relTime(lm.sentAt)) : ''}</span></div>
            <div class="conv-bottom"><span class="conv-preview">${preview || '—'}</span>${c.unread ? '<span class="unread-dot"></span>' : ''}</div>
          </div>
        </button>`;
      }).join('');

  return `
  <div class="messages-layout card ${selected ? 'thread-open' : ''}">
    <aside class="conv-pane">
      <div class="conv-head">
        <div>
          <div class="eyebrow">${icon('messages')} ${e(t('messages.title'))}</div>
          <h2 class="conv-title">${e(t('messages.title'))}</h2>
        </div>
        ${(data.messages && data.messages.unreadTotal) ? `<span class="chip chip-accent">${data.messages.unreadTotal} ${e(t('notif.unseen'))}</span>` : ''}
      </div>
      <label class="search-box">
        ${icon('search')}
        <input type="search" data-input="conv-search" placeholder="${e(t('messages.search'))}" value="${e(app.ui.convSearch || '')}" autocomplete="off">
      </label>
      <div class="conv-list">${listHtml}</div>
    </aside>
    ${renderThread(app, selected, myId)}
  </div>`;
}
