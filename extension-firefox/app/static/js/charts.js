// Lightweight SVG/CSS charts (no external libraries).
import { fmtNum, clamp, esc } from './util.js';
import { t } from './i18n.js';

export function ring(value, { max = 5, size = 172, stroke = 13, sub = '', suffix = '', label = '', decimals = 2, colorClass = '', gid = 'ringGrad' } = {}) {
  const num = Number(value);
  const valid = Number.isFinite(num);
  const r = 68;
  const c = 2 * Math.PI * r;
  const pct = valid ? clamp(num / max, 0, 1) : 0;
  const dash = c * pct;
  const display = valid ? fmtNum(num, decimals) : '—';
  return `
  <div class="ring-wrap ${colorClass}" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 160 160" width="${size}" height="${size}" aria-hidden="true">
      <defs>
        <linearGradient id="${gid}" x1="20" y1="20" x2="140" y2="140" gradientUnits="userSpaceOnUse">
          <stop stop-color="#6366f1"/><stop offset=".55" stop-color="#8b5cf6"/><stop offset="1" stop-color="#ff7a59"/>
        </linearGradient>
      </defs>
      <circle cx="80" cy="80" r="${r}" fill="none" stroke="var(--ring-track)" stroke-width="${stroke}"/>
      <circle cx="80" cy="80" r="${r}" fill="none" stroke="url(#${gid})" stroke-width="${stroke}" stroke-linecap="round"
        stroke-dasharray="${dash.toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 80 80)" class="ring-progress"/>
    </svg>
    <div class="ring-center">
      <div class="ring-value">${esc(display)}${suffix ? `<span class="ring-suffix">${esc(suffix)}</span>` : ''}</div>
      ${sub ? `<div class="ring-sub">${esc(sub)}</div>` : ''}
    </div>
    ${label ? `<div class="ring-label">${esc(label)}</div>` : ''}
  </div>`;
}

export function gradeDistribution(dist) {
  const d = dist || {};
  const vals = [5, 4, 3, 2, 1];
  const total = vals.reduce((s, v) => s + (Number(d[String(v)]) || 0), 0) || 1;
  const rows = vals.map((v) => {
    const n = Number(d[String(v)]) || 0;
    const pct = Math.round((n / total) * 100);
    return `<div class="dist-row">
      <span class="grade-dot g-${v}">${v}</span>
      <div class="dist-bar"><div class="dist-fill g-${v}-bg" style="width:${Math.max(pct, n ? 4 : 0)}%"></div></div>
      <span class="dist-count">${n}</span>
    </div>`;
  }).join('');
  return `<div class="dist">${rows}</div>`;
}

export function absenceDonut({ justified = 0, unjustified = 0, nonJustified = 0, total = 0, size = 132 } = {}) {
  const sum = Math.max(1, justified + unjustified + nonJustified);
  const j = (justified / sum) * 100;
  const u = (unjustified / sum) * 100;
  const n = (nonJustified / sum) * 100;
  const style = (justified + unjustified + nonJustified) === 0
    ? 'background: conic-gradient(var(--surface-3) 0 100%)'
    : `background: conic-gradient(var(--info) 0 ${j}%, var(--danger) ${j}% ${j + u}%, var(--amber) ${j + u}% 100%)`;
  return `<div class="donut" style="width:${size}px;height:${size}px;${style}">
    <div class="donut-hole"><span class="donut-total">${total}</span><span class="donut-sub">${esc(t('nav.absences').toLowerCase())}</span></div>
  </div>`;
}

export function miniBars(values, { max = 5, width = 120, height = 34, color = 'var(--accent)' } = {}) {
  const vals = (values || []).filter((v) => typeof v === 'number' && !isNaN(v));
  if (!vals.length) return '';
  const step = width / Math.max(vals.length - 1, 1);
  const pts = vals.map((v, i) => {
    const x = vals.length === 1 ? width / 2 : i * step;
    const y = height - (clamp(v / max, 0, 1) * (height - 6)) - 3;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const last = pts.split(' ').pop().split(',');
  return `<svg class="mini-bars" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true">
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="3.2" fill="${color}"/>
  </svg>`;
}

export function progressBar(pct, cls = '') {
  return `<div class="progress ${cls}"><div class="progress-fill" style="width:${clamp(pct, 0, 100).toFixed(1)}%"></div></div>`;
}
