// App shell: sidebar, topbar, banners, popovers, modal, toasts, and page router.
import { t } from '../i18n.js';
import { icon, logoMark } from '../icons.js';
import * as U from '../util.js';
import {
  e, avatar, NAV_MAIN, NAV_SCHOOL, BOTTOM_NAV, PAGE_META, pageTitle, pendingActive, notifInfo
} from './common.js';
import { renderOverview } from './overview.js';
import { renderGrades, renderSchedule, renderAbsences, renderExams } from './academics.js';
import { renderMessages } from './messages.js';
import { renderHelpdesk } from './helpdesk.js';
import { renderAnnouncements, renderLiterature, renderActivities, renderCalendar } from './more.js';
import { renderSettings } from './settings.js';
import { renderLogin } from './login.js';

export { renderLogin };

function pageHtml(app) {
  switch (app.route) {
    case 'grades': return renderGrades(app);
    case 'schedule': return renderSchedule(app);
    case 'absences': return renderAbsences(app);
    case 'exams': return renderExams(app);
    case 'messages': return renderMessages(app);
    case 'announcements': return renderAnnouncements(app);
    case 'literature': return renderLiterature(app);
    case 'activities': return renderActivities(app);
    case 'calendar': return renderCalendar(app);
    case 'helpdesk': return renderHelpdesk(app);
    case 'settings': return renderSettings(app);
    case 'overview':
    default: return renderOverview(app);
  }
}

function navButton(app, [id, iconName]) {
  const active = app.route === id;
  let badge = '';
  if (id === 'messages') {
    const n = (app.state.data && app.state.data.messages && app.state.data.messages.unreadTotal) || 0;
    if (n > 0) badge = `<span class="nav-badge">${n > 99 ? '99+' : n}</span>`;
  }
  if (id === 'exams') {
    const todayStr = U.localDateStr(new Date());
    const n = ((app.state.data && app.state.data.exams) || []).filter((x) => { const d = x.day || String(x.date || '').slice(0, 10); return d >= todayStr && U.daysUntil(d) <= 7; }).length;
    if (n > 0) badge = `<span class="nav-badge soft">${n}</span>`;
  }
  if (id === 'overview') {
    const n = (app.state.changes && app.state.changes.unseenCount) || 0;
    if (n > 0) badge = `<span class="nav-badge">${n > 9 ? '9+' : n}</span>`;
  }
  return `<button type="button" class="nav-item ${active ? 'active' : ''}" data-route="${id}"${active ? ' aria-current="page"' : ''}>
    ${icon(iconName)}<span class="nav-label">${e(t(`nav.${id}`))}</span>${badge}
  </button>`;
}

function renderSidebar(app) {
  const data = app.state.data || {};
  const profile = data.profile || {};
  const header = data.header || {};
  const name = profile.fullName || [profile.firstName, profile.lastName].filter(Boolean).join(' ') || 'Kompas';
  const profession = String(header.profession || '').replace(/\s*\(\s*\d{4}\s*\/\s*\d{4}\s*\)\s*$/, '').trim();
  return `
  <aside class="sidebar">
    <div class="side-brand">
      ${logoMark('side-logo')}
      <div><div class="side-name">Kompas</div></div>
    </div>
    <button type="button" class="side-profile" data-route="settings">
      ${avatar(name, profile.picture, 'md')}
      <span class="sp-main"><b>${e(name)}</b><small>${e([header.classLabel, profession].filter(Boolean).join(' · ')) || e(t('nav.account'))}</small></span>
      ${icon('chevron-right', 'ic-sm muted')}
    </button>
    <nav class="side-nav">
      ${NAV_MAIN.map((x) => navButton(app, x)).join('')}
      <div class="side-divider"><span>${e(t('nav.school'))}</span></div>
      ${NAV_SCHOOL.map((x) => navButton(app, x)).join('')}
    </nav>
    <div class="side-foot">
      <div class="side-foot-row">
        <button type="button" class="side-link ${app.route === 'settings' ? 'active' : ''}" data-route="settings">${icon('settings')} ${e(t('nav.settings'))}</button>
        <button type="button" class="icon-btn" data-action="theme-toggle" title="${e(t('top.toggle_theme'))}" aria-label="${e(t('top.toggle_theme'))}">${icon(app.themeIsDark ? 'sun' : 'moon')}</button>
      </div>
    </div>
  </aside>`;
}

function renderTopbar(app) {
  const data = app.state.data || {};
  const header = data.header || {};
  const notifCount = (data.notifications && data.notifications.count) || 0;
  const title = pageTitle(app.route);
  const sub = [header.classLabel, header.schoolName].filter(Boolean).join(' · ');
  const cy = app.state.currentYear || {};
  const yearName = cy.name || header.yearName || '';
  const showYear = !!(yearName && app.state.authenticated);
  return `
  <header class="topbar">
    <div class="top-left">
      <div class="top-titles">
        <div class="top-title-row">
          <h1 class="top-title">${e(title)}</h1>
          ${showYear ? `<button type="button" class="year-pill ${app.switchingYear ? 'busy' : ''}" data-action="toggle-years" aria-haspopup="menu" aria-expanded="${app.ui.yearOpen ? 'true' : 'false'}" aria-label="${e(t('year.switch'))}: ${e(yearName)}" title="${e(t('year.switch'))}" ${app.switchingYear ? 'disabled' : ''}>
            ${app.switchingYear ? '<span class="spinner tiny"></span>' : icon('calendar')}<span>${e(yearName)}</span>${icon('chevron-down', 'chev')}
          </button>` : ''}
        </div>
        <div class="top-sub">${e(sub || t('brand.tagline'))}</div>
      </div>
    </div>
    <div class="top-right">
      <div class="notif-wrap">
        <button type="button" class="icon-btn bell-btn" data-action="toggle-notifs" aria-haspopup="dialog" aria-expanded="${app.ui.notifOpen ? 'true' : 'false'}" aria-controls="notif-pop" aria-label="${e(t('top.notifications'))}" title="${e(t('top.notifications'))}">
          ${icon('bell')}${notifCount > 0 ? `<span class="bell-badge">${notifCount > 99 ? '99+' : notifCount}</span>` : ''}
        </button>
      </div>
      <button type="button" class="icon-btn only-desktop" data-action="theme-toggle" title="${e(t('top.toggle_theme'))}">${icon(app.themeIsDark ? 'sun' : 'moon')}</button>
      <button type="button" class="avatar-btn" data-route="settings" title="${e(t('nav.settings'))}">
        ${avatar(((data.profile || {}).fullName || 'K'), (data.profile || {}).picture, 'sm')}
      </button>
    </div>
  </header>`;
}

function renderBanner(app) {
  const s = app.state;
  const banners = [];
  const cy = s.currentYear || {};
  const years = Array.isArray(s.years) ? s.years : [];
  if (s.authenticated && cy.isArchived) {
    const active = years.find((y) => y && (y.isActivated || !y.isLocked) && String(y.id) !== String(cy.id))
      || years.slice().sort((a, b) => Number(b.id) - Number(a.id))[0];
    banners.push(`<div class="banner banner-info banner-year">${icon('history')}<span>${e(t('year.archived_banner', { year: cy.name || '' }))}</span>${active && String(active.id) !== String(cy.id) ? `<button type="button" class="btn btn-sm btn-primary" data-action="switch-year" data-year="${e(active.id)}">${e(t('year.back_current', { year: active.name || '' }))}</button>` : ''}</div>`);
  }
  return banners.length ? `<div class="banners">${banners.join('')}</div>` : '';
}

function notifPrefRow(app) {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  if (!supported) return '';
  const perm = Notification.permission;
  const local = app.local || {};
  if (perm === 'granted') {
    const on = !!local.notify;
    return `<button type="button" class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on ? 'true' : 'false'}" data-action="toggle-notify" title="${e(t('settings.notifications'))}">
      <span class="switch-knob"></span><span class="switch-label">${e(t(on ? 'settings.notify_on' : 'settings.notify_off'))}</span>
    </button>`;
  }
  if (perm === 'denied') return `<span class="muted small notif-denied">${e(t('settings.notify_denied'))}</span>`;
  return `<button type="button" class="btn btn-soft btn-sm" data-action="enable-notify">${icon('bell')} ${e(t('settings.notify_enable'))}</button>`;
}

function renderNotifPopover(app) {
  if (!app.ui.notifOpen) return '';
  const data = app.state.data || {};
  const items = (data.notifications && data.notifications.items) || [];
  const list = items.length ? items.map((item) => {
    const info = notifInfo(item);
    return `<button type="button" class="notif-item ${item.isSeen ? '' : 'unread'}" data-action="notif-seen" data-id="${e(item.id)}">
      <span class="notif-ic ${info.cls}">${icon(info.icon)}</span>
      <span class="notif-main"><b>${e(info.text)}</b><small>${item.date ? e(U.relTime(item.date)) : ''}</small></span>
      ${item.isSeen ? '' : '<span class="unread-dot"></span>'}
    </button>`;
  }).join('') : `<div class="pop-empty">${icon('bell')}<span>${e(t('notif.none'))}</span></div>`;
  return `
  <div class="popover-backdrop" data-action="close-popovers"></div>
  <div class="notif-pop card" id="notif-pop" role="dialog" aria-modal="true" aria-label="${e(t('notif.title'))}" tabindex="-1">
    <div class="notif-pop-head"><b>${e(t('notif.title'))}</b>${data.notifications && data.notifications.count ? `<span class="chip chip-accent tiny">${data.notifications.count} ${e(t('notif.unseen'))}</span>` : ''}</div>
    <div class="notif-pop-list">${list}</div>
    <div class="notif-pop-foot notif-pop-foot-row">
      ${notifPrefRow(app)}
      <button type="button" class="link-btn" data-route="settings">${e(t('nav.settings'))} ${icon('chevron-right', 'ic-xs')}</button>
    </div>
  </div>`;
}

function renderYearPopover(app) {
  if (!app.ui.yearOpen) return '';
  const s = app.state || {};
  const years = [...(s.years || [])].filter((y) => y && y.id != null).sort((a, b) => Number(b.id) - Number(a.id));
  const curId = s.currentYear && s.currentYear.id;
  const items = years.map((y) => {
    const active = String(y.id) === String(curId);
    const archived = !!(y.isLocked || y.isActivated === false);
    return `<button type="button" class="year-item ${active ? 'active' : ''}" data-action="switch-year" data-year="${e(y.id)}" ${app.switchingYear ? 'disabled' : ''}>
      <span class="year-item-name">${e(y.name || String(y.id))}</span>
      ${active ? `<span class="year-check">${icon('check')}</span>` : (archived ? `<span class="year-hist" title="${e(t('year.archive'))}">${icon('history')}</span>` : '')}
    </button>`;
  }).join('');
  return `
  <div class="popover-backdrop" data-action="close-popovers"></div>
  <div class="year-pop card" id="year-pop" role="menu" aria-label="${e(t('year.school_year'))}" tabindex="-1">
    <div class="year-pop-head">${icon('calendar')} ${e(t('year.school_year'))}</div>
    <div class="year-pop-list">${items || `<span class="muted small">${e(t('year.none'))}</span>`}</div>
  </div>`;
}

function renderBottomNav(app) {
  const moreActive = ['announcements', 'literature', 'activities', 'calendar', 'helpdesk', 'settings'].includes(app.route);
  return `<nav class="bottom-nav">
    ${BOTTOM_NAV.map(([id, ic]) => {
      const active = app.route === id;
      let badge = '';
      if (id === 'messages') {
        const n = (app.state.data && app.state.data.messages && app.state.data.messages.unreadTotal) || 0;
        if (n > 0) badge = `<span class="nav-badge">${n > 9 ? '9+' : n}</span>`;
      }
      return `<button type="button" class="bn-item ${active ? 'active' : ''}" data-route="${id}"${active ? ' aria-current="page"' : ''}>${icon(ic)}<span>${e(t(`nav.${id}`))}</span>${badge}</button>`;
    }).join('')}
    <button type="button" class="bn-item ${moreActive ? 'active' : ''}" data-action="toggle-more" aria-haspopup="dialog" aria-expanded="${app.ui.moreOpen ? 'true' : 'false'}" aria-controls="more-sheet">${icon('more')}<span>${e(t('nav.more'))}</span></button>
  </nav>`;
}

function renderMoreSheet(app) {
  if (!app.ui.moreOpen) return '';
  return `<div class="sheet-backdrop" data-action="close-popovers"></div>
  <div class="more-sheet" id="more-sheet" role="dialog" aria-modal="true" aria-label="${e(t('nav.more'))}" tabindex="-1">
    <div class="sheet-handle"></div>
    <div class="sheet-grid">
      ${NAV_SCHOOL.map(([id, ic]) => `<button type="button" class="sheet-item ${app.route === id ? 'active' : ''}" data-route="${id}">${icon(ic)}<span>${e(t(`nav.${id}`))}</span></button>`).join('')}
      <button type="button" class="sheet-item ${app.route === 'settings' ? 'active' : ''}" data-route="settings">${icon('settings')}<span>${e(t('nav.settings'))}</span></button>
      ${(typeof window !== 'undefined' && window.KOMPAS_EXT) ? `<button type="button" class="sheet-item" data-action="open-classic-edukom">${icon('external')}<span>${e(t(window.parent !== window ? 'settings.classic_edukom' : 'settings.open_edukom'))}</span></button>` : ''}
    </div>
  </div>`;
}

function renderModal(app) {
  const m = app.modal;
  if (!m) return '';
  return `<div class="modal-backdrop" data-action="close-modal">
    <div class="modal-card card" id="modal-card" role="dialog" aria-modal="true" aria-label="${e(m.title || '')}" tabindex="-1">
      <span class="modal-ic ${m.danger ? 'danger' : ''}">${icon(m.icon || 'info')}</span>
      <h3>${e(m.title || '')}</h3>
      <p>${e(m.text || '')}</p>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-action="close-modal">${e(t('common.cancel'))}</button>
        ${m.secondary ? `<button type="button" class="btn btn-danger-soft" data-action="modal-secondary">${e(m.secondary.label)}</button>` : ''}
        <button type="button" class="btn ${m.danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-modal">${e(m.confirmLabel || t('common.confirm'))}</button>
      </div>
    </div>
  </div>`;
}

export function renderToasts(app) {
  const list = app.toasts || [];
  if (!list.length) return '';
  const ic = { success: 'check-circle', error: 'alert', warn: 'alert', info: 'info' };
  return `<div class="toasts" id="toasts">${list.map((toast) => `
    <div class="toast toast-${toast.type || 'info'}" data-toast-id="${toast.id}" role="${toast.type === 'error' ? 'alert' : 'status'}">
      ${icon(ic[toast.type] || 'info')}<span>${e(toast.message)}</span>
      ${toast.action && toast.action.label ? `<button type="button" class="toast-act" data-action="${e(toast.action.action || '')}">${e(toast.action.label)}</button>` : ''}
      <button type="button" class="toast-x" data-action="dismiss-toast" data-id="${toast.id}" aria-label="${e(t('common.close'))}">${icon('x', 'ic-xs')}</button>
    </div>`).join('')}</div>`;
}

function renderCredit(app) {
  if (app.route !== 'settings') return '';
  return `<div class="ext-credit">${icon('star')} <span>${e(t('settings.credit'))} <a href="https://github.com/landmine111" target="_blank" rel="noopener noreferrer">Bosnianlandmine</a></span></div>`;
}

export function renderApp(app) {
  const isLoginScreen = app.ui.loginScreen && !app.route;
  // Login is handled by app.js when app.ui.loginScreen is true.
  return `
  <div class="app-shell theme-${app.theme || 'light'}">
    ${renderSidebar(app)}
    <div class="main-col">
      ${renderTopbar(app)}
      ${renderBanner(app)}
      <main class="page" id="page">${pageHtml(app)}</main>
    </div>
    ${renderBottomNav(app)}
    ${renderMoreSheet(app)}
    ${renderNotifPopover(app)}
    ${renderYearPopover(app)}
    ${renderModal(app)}
    ${renderCredit(app)}
  </div>`;
}
