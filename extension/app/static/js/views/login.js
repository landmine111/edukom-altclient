// Extension login screen; sign-in happens on Edukom.
import { t, getLang } from '../i18n.js';
import { icon, logoMark } from '../icons.js';
import { e } from './common.js';

function loginArt() {
  return `
  <section class="login-art" aria-hidden="true">
    <div class="art-glow g1"></div>
    <div class="art-glow g2"></div>
    <div class="login-brand">
      ${logoMark('brand-logo')}
      <div><div class="brand-name">Kompas</div><div class="brand-tag">${e(t('brand.tagline'))}</div></div>
    </div>
    <div class="art-copy">
      <h1>${e(t('login.headline_a'))}<br><span class="grad-text">${e(t('login.headline_b'))}</span></h1>
    </div>
  </section>`;
}

export function renderLogin(app) {
  const s = app.state || {};
  const hasData = !!s.hasData;
  const lang = getLang();
  const langToggle = `<div class="login-lang" role="group" aria-label="${e(t('login.lang'))}">
    <button type="button" class="login-lang-btn ${lang === 'en' ? 'active' : ''}" data-action="login-lang" data-lang="en" aria-pressed="${lang === 'en' ? 'true' : 'false'}">EN</button>
    <button type="button" class="login-lang-btn ${lang === 'sr' ? 'active' : ''}" data-action="login-lang" data-lang="sr" aria-pressed="${lang === 'sr' ? 'true' : 'false'}">SR</button>
  </div>`;
  return `
  <div class="login-screen ext-login">
    ${loginArt()}
    <section class="login-right">
      <div class="login-right-inner">
        <div class="login-top">${langToggle}</div>
        <div class="login-card">
          <div class="login-card-head">
            <div class="eyebrow">${icon('shield')} ${e(t('ext.login.eyebrow'))}</div>
            <h2>${e(t('ext.login.title'))}</h2>
            <p>${e(t('ext.login.subtitle'))}</p>
          </div>
          <a class="btn btn-primary btn-block" href="https://ucenik.edukom.org/" target="_blank" rel="noopener">${icon('external')} ${e(t('ext.login.open'))}</a>
          <p class="muted small ext-login-hint">${e(t('ext.login.hint'))}</p>
          ${hasData ? `<button type="button" class="btn btn-ghost btn-block" data-action="continue-cached">${icon('layers')} ${e(t('login.continue_cached'))}</button>` : ''}
        </div>
      </div>
    </section>
  </div>`;
}
