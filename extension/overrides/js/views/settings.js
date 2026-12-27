// Settings page: student card and appearance.
import { t, getLang } from '../i18n.js';
import { icon } from '../icons.js';
import * as U from '../util.js';
import { e, avatar } from './common.js';

function seg(action, key, options, current) {
  return `<div class="segmented">${options.map(([val, label]) =>
    `<button type="button" class="seg ${String(current) === String(val) ? 'active' : ''}" data-action="${action}" data-key="${key}" data-value="${val}">${e(label)}</button>`
  ).join('')}</div>`;
}

function infoItem(labelKey, value, extraClass = '') {
  if (!value) return '';
  return `<div class="stc-item${extraClass ? ` ${extraClass}` : ''}"><span>${e(t(labelKey))}</span><b>${e(value)}</b></div>`;
}

export function renderSettings(app) {
  const s = app.state;
  const auth = s.auth || {};
  const data = s.data || {};
  const profile = data.profile || {};
  const header = data.header || {};
  const card = data.studentCard || {};
  const claims = s.claims || {};
  const local = app.local || {};
  const lang = getLang();
  const script = local.script === 'cyrillic' ? 'cyrillic' : 'latin';

  const classes = Array.isArray(card.classes) ? card.classes : [];
  const curYearId = claims.selectedSchoolYearId || (s.currentYear && s.currentYear.id) || '';
  const curClass = classes.find((c) => String(c.schoolYearId) === String(curYearId) && c.isActive)
    || classes.find((c) => String(c.schoolYearId) === String(curYearId))
    || classes.find((c) => c.isActive)
    || classes[0]
    || null;
  const classLabel = curClass ? [curClass.className, curClass.groupName].filter(Boolean).join(' · ') : (header.classLabel || '');
  const cleanProfession = (v) => String(v || '').replace(/\s*\(\s*\d{4}\s*\/\s*\d{4}\s*\)\s*$/, '').trim();
  const profession = cleanProfession(card.profession || header.profession || '');
  const schoolYear = (curClass && curClass.schoolYear) || header.yearName || ((s.currentYear && s.currentYear.name) || '');
  const status = card.status || '';
  const dobRaw = card.dateOfBirth ? String(card.dateOfBirth).slice(0, 10) : '';
  const dob = dobRaw ? U.fmtDate(dobRaw, 'short') : '';
  const birthPlace = [card.placeOfBirth, card.municipalityOfBirth].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ');
  const address = card.address || '';
  const family = Array.isArray(card.family) ? card.family.filter((p) => p && p.fullName) : [];
  const email = card.email || profile.email || (profile.userName || '') || auth.email || '—';
  const displayName = card.fullName || profile.fullName || [profile.firstName, profile.lastName].filter(Boolean).join(' ') || auth.email || 'Kompas';
  const parentName = card.fullNameWithParent && card.fullNameWithParent !== displayName ? card.fullNameWithParent : '';
  const picture = card.picture || profile.picture || '';

  const details = [
    infoItem('ext.card.class', classLabel),
    infoItem('ext.card.profession', profession),
    infoItem('ext.card.year', schoolYear),
    infoItem('ext.card.dob', dob),
    infoItem('ext.card.birthplace', birthPlace),
    infoItem('ext.card.address', address, 'stc-wide'),
  ].join('');
  const familyHtml = family.length
    ? `<div class="stc-item stc-wide"><span>${e(t('ext.card.family'))}</span><div class="stc-family">${family.map((p) => `<div class="stc-person"><b>${e(p.fullName)}</b>${p.relationType ? `<small>${e(p.relationType)}</small>` : ''}</div>`).join('')}</div></div>`
    : '';
  const gridHtml = (details || familyHtml) ? `<div class="stc-grid">${details}${familyHtml}</div>` : '';

  const isExt = typeof window !== 'undefined' && window.KOMPAS_EXT;
  const openEdukom = isExt
    ? `<button type="button" class="btn btn-ghost" data-action="open-classic-edukom">${icon('external')} ${e(t(window.parent !== window ? 'settings.classic_edukom' : 'settings.open_edukom'))}</button>`
    : '';

  return `
  <div class="page-stack">
    <div class="grid settings-grid ext-settings-grid">
      <section class="card span-7 settings-account ext-student-card">
        <div class="account-top stc-top">
          ${avatar(displayName, picture, 'xl')}
          <div class="account-main">
            <div class="eyebrow">${icon('user')} ${e(t('settings.account'))}</div>
            <div class="stc-name-row">
              <h2 class="account-name">${e(displayName)}</h2>
              ${status ? `<span class="chip chip-soft tiny stc-status">${e(status)}</span>` : ''}
            </div>
            ${parentName ? `<div class="stc-parentname">${e(parentName)}</div>` : ''}
            <div class="account-email" data-no-translit>${e(email)}</div>
          </div>
        </div>
        ${gridHtml}
        <div class="account-actions stc-actions">
          ${auth.authenticated ? `<button type="button" class="btn btn-ghost" data-action="ask-logout">${icon('logout')} ${e(t('settings.logout'))}</button>` : ''}
          ${openEdukom}
        </div>
      </section>

      <section class="card span-5">
        <div class="card-head"><h3 class="card-title">${e(t('settings.appearance'))}</h3>${icon('sun', 'muted')}</div>
        <div class="setting-row"><div><b>${e(t('settings.theme'))}</b></div>
          ${seg('set-setting', 'theme', [['light', t('settings.theme.light')], ['dark', t('settings.theme.dark')], ['system', t('settings.theme.system')]], local.theme || 'system')}</div>
        <div class="setting-row"><div><b>${e(t('settings.language'))}</b></div>
          ${seg('set-setting', 'lang', [['en', 'English'], ['sr', 'Srpski']], lang)}</div>
        ${lang === 'sr' ? `<div class="setting-row"><div><b>${e(t('settings.script'))}</b></div>
          ${seg('set-setting', 'script', [['latin', t('settings.script.latin')], ['cyrillic', t('settings.script.cyrillic')]], script)}</div>` : ''}
        <div class="setting-row"><div><b>${e(t('settings.text_size'))}</b></div>
          ${seg('set-setting', 'textSize', [['small', t('settings.text_size.small')], ['normal', t('settings.text_size.normal')], ['large', t('settings.text_size.large')]], local.textSize || 'normal')}</div>
      </section>
    </div>
    <div class="ext-credit">${icon('star')} <span>${e(t('settings.credit'))} <a href="https://github.com/landmine111" target="_blank" rel="noopener noreferrer">Bosnianlandmine</a></span></div>
  </div>`;
}
