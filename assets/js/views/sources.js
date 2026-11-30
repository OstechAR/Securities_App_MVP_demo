import { html, safeUrl } from '../dom.js';
import { formatDate } from '../format.js';
import { icon } from '../icons.js';
import { companyHeader, companyTabs } from './common.js';

export const FILING_FILTERS = [
  ['all', 'All'],
  ['annual', '10-K'],
  ['quarterly', '10-Q'],
  ['current', '8-K'],
  ['other', 'Other'],
];

export function filingCategory(form) {
  const f = String(form || '').toUpperCase();
  if (/^10-K/.test(f) || /^20-F/.test(f) || /^40-F/.test(f)) return 'annual';
  if (/^10-Q/.test(f)) return 'quarterly';
  if (/^8-K/.test(f) || /^6-K/.test(f)) return 'current';
  return 'other';
}

function link(url, label) {
  const href = safeUrl(url);
  return href ? html`<a class="text-link" href="${href}" target="_blank" rel="noopener noreferrer">${label} ${icon('external', { size: 14 })}</a>` : html`<span class="muted small">Link unavailable</span>`;
}

export function sourcesView(state) {
  const d = state.company.data;
  const device = state.device.device;
  const { filter, limit } = state.filings;
  const all = d.filings || [];
  const filtered = filter === 'all' ? all : all.filter((f) => filingCategory(f.form) === filter);
  const shown = filtered.slice(0, limit);
  const counts = Object.fromEntries(FILING_FILTERS.map(([k]) => [k, k === 'all' ? all.length : all.filter((f) => filingCategory(f.form) === k).length]));

  const sources = html`<section class="source-list" aria-labelledby="dataSourcesTitle">
    <h2 class="visually-hidden" id="dataSourcesTitle">Data sources</h2>
    <article class="card-soft source">
      <h3>SEC Company Facts</h3><p class="muted">Structured XBRL facts behind the financial metrics, share counts and dividend fields.</p>${link(d.sources?.secCompanyFacts, 'Open source')}
    </article>
    <article class="card-soft source">
      <h3>SEC Submissions</h3><p class="muted">Registrant metadata and the filing history listed here.</p>${link(d.sources?.secSubmissions, 'Open source')}
    </article>
    ${d.market?.available
      ? html`<article class="card-soft source"><h3>${d.market.provider || 'Market data provider'}</h3><p class="muted">Quotes and historical prices, retrieved server-side.</p>${link(d.sources?.marketProvider, 'Provider')}</article>`
      : ''}
  </section>`;

  const filings = html`<section class="card" aria-labelledby="filingsTitle">
    <div class="card-head"><div><p class="eyebrow">Recent filings</p><h2 class="card-title" id="filingsTitle">Original documents</h2></div><span class="tag">${filtered.length}</span></div>
    <div class="chip-row filter-row" role="group" aria-label="Filter filings by form">
      ${FILING_FILTERS.map(([k, label]) => html`<button type="button" class="chip ${filter === k ? 'active' : ''}" aria-pressed="${filter === k}" data-action="filings-filter" data-filter="${k}" ${counts[k] ? '' : 'disabled'}>${label}<span class="chip-count">${counts[k]}</span></button>`)}
    </div>
    ${shown.length
      ? html`<ul class="filing-list" role="list">
          ${shown.map((f) => {
            const href = safeUrl(f.url);
            const body = html`<span class="form-pill">${f.form}</span>
              <span class="filing-text"><span class="filing-title">${f.description || f.primaryDocument || 'SEC filing'}</span><span class="muted small">${icon('clock', { size: 12 })} Filed ${formatDate(f.filingDate)}</span></span>
              ${href ? icon('external', { size: 16 }) : ''}`;
            return html`<li>${href ? html`<a class="filing" href="${href}" target="_blank" rel="noopener noreferrer">${body}</a>` : html`<div class="filing">${body}</div>`}</li>`;
          })}
        </ul>`
      : html`<p class="notice">No filings in this category.</p>`}
    ${filtered.length > shown.length ? html`<button type="button" class="btn btn-block" data-action="filings-more">Show more (${filtered.length - shown.length} remaining)</button>` : ''}
  </section>`;

  const head = html`${companyHeader(d, { compact: true })}${device === 'mobile' ? '' : companyTabs(d.symbol, 'sources')}`;
  const intro = html`<div class="section-head section"><div><p class="eyebrow">Verification</p><h2 class="section-title">Sources</h2></div></div>`;
  if (device === 'mobile') return html`${head}${intro}<div class="layout layout-stack">${sources}${filings}</div>`;
  return html`${head}${intro}<div class="layout layout-split layout-sources"><div class="layout-main">${filings}</div><aside class="layout-side">${sources}</aside></div>`;
}
