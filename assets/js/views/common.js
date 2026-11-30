import { RANGES } from '../config.js';
import { html } from '../dom.js';
import { compactCurrency, compactNumber, currency, direction, formatDate, percent } from '../format.js';
import { icon } from '../icons.js';

export function pageHeader({ eyebrow, title, subtitle, back, aside }) {
  return html`
    ${back ? html`<a class="back-link" href="${back.href}">${icon('back', { size: 16 })}<span>${back.label}</span></a>` : ''}
    <header class="page-header">
      <div class="page-header-text">
        ${eyebrow ? html`<p class="eyebrow">${eyebrow}</p>` : ''}
        <h1 class="page-title" tabindex="-1">${title}</h1>
        ${subtitle ? html`<p class="page-subtitle">${subtitle}</p>` : ''}
      </div>
      ${aside ? html`<div class="page-header-aside">${aside}</div>` : ''}
    </header>`;
}

export function rangeControl(active, label = 'Time range') {
  return html`<div class="segmented range-control" role="group" aria-label="${label}">
    ${RANGES.map(
      (r) => html`<button type="button" class="segment ${r === active ? 'active' : ''}" aria-pressed="${r === active}" data-action="set-range" data-range="${r}">${r}</button>`,
    )}
  </div>`;
}

export function metric({ label, value, note, tone }) {
  return html`<div class="metric">
    <div class="metric-label">${label}</div>
    <div class="metric-value ${tone ? `tone-${tone}` : ''}">${value}</div>
    ${note ? html`<div class="metric-note">${note}</div>` : ''}
  </div>`;
}

export function changeBadge(value) {
  const dir = direction(value);
  const arrow = dir === 'up' ? '▲' : dir === 'down' ? '▼' : '';
  return html`<span class="change change-${dir}">${arrow ? html`<span aria-hidden="true">${arrow}</span>` : ''}${percent(value)}</span>`;
}

export function loadingBlock(text = 'Loading…') {
  return html`<div class="state-block" role="status"><span class="spinner" aria-hidden="true"></span><span>${text}</span></div>`;
}

export function errorBlock(message, retryAction, extra = {}) {
  const attrs = Object.entries(extra)
    .map(([k, v]) => html` data-${k}="${v}"`);
  return html`<div class="state-block state-error" role="alert">
    ${icon('alert', { size: 18 })}<span>${message}</span>
    ${retryAction ? html`<button type="button" class="btn btn-small" data-action="${retryAction}"${attrs}>${icon('refresh', { size: 14 })} Retry</button>` : ''}
  </div>`;
}

export function searchForm({ id, placeholder = 'Search ticker or company name', value = '', size = 'large', autofocus = false }) {
  return html`<form class="search-form search-${size}" data-form="search" role="search">
    <label class="visually-hidden" for="${id}">Search companies</label>
    <div class="combobox" data-typeahead>
      ${icon('search', { size: 18 })}
      <input id="${id}" name="q" type="search" value="${value}" placeholder="${placeholder}" autocomplete="off" autocapitalize="characters" spellcheck="false"
        role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="${id}-list" ${autofocus ? 'data-autofocus' : ''} enterkeyhint="search" />
      <ul class="typeahead-list" id="${id}-list" role="listbox" hidden></ul>
    </div>
    <button class="btn btn-gold" type="submit">Search</button>
  </form>`;
}

export function quickPicks(symbols) {
  return html`<div class="chip-row" aria-label="Popular tickers">
    ${symbols.map((s) => html`<a class="chip" href="#/c/${s}">${s}</a>`)}
  </div>`;
}

export function noCompany(state, sectionTitle) {
  return html`<section class="empty-state card">
    <div class="empty-icon">${icon('building', { size: 28 })}</div>
    <p class="eyebrow">${sectionTitle}</p>
    <h1 class="page-title" tabindex="-1">Choose a company to begin</h1>
    <p class="muted">Search a U.S. public company by ticker or name. This section opens with that company's data.</p>
    ${searchForm({ id: 'emptySearch', size: 'medium' })}
    ${quickPicks(state.quickPicks)}
  </section>`;
}

export function companyHeader(d, { compact = false } = {}) {
  const q = d.market?.quote || {};
  const exchange = (d.company?.exchanges || [])[0];
  return html`<header class="company-header ${compact ? 'compact' : ''}">
    <div class="company-id">
      <div class="ticker-badge" aria-hidden="true">${d.symbol.slice(0, 4)}</div>
      <div class="company-id-text">
        <p class="eyebrow">${exchange || 'SEC registrant'}${d.demo ? ' · Demo data' : ''}</p>
        <h1 class="page-title company-name" tabindex="-1">${displayName(d)}</h1>
        <p class="page-subtitle"><span class="mono">${d.symbol}</span>${d.company?.sicDescription ? html` · ${d.company.sicDescription}` : ''}</p>
      </div>
    </div>
    <div class="quote">
      <div class="quote-price" data-quote-price>${currency(q.close, 2)}</div>
      <div class="quote-change">${changeBadge(q.percentChange)}<span class="muted small" data-quote-note>${d.market?.available ? (q.datetime ? `As of ${formatDate(q.datetime, { time: false })}` : 'Latest quote') : 'Quote unavailable'}</span></div>
      ${compact ? '' : html`<a class="btn btn-small btn-outline-gold practice-btn" href="#/training?symbol=${d.symbol}">${icon('compare', { size: 14 })} Practice trade</a>`}
    </div>
    ${compact ? '' : quoteStrip(q)}
  </header>`;
}

/** The market data provider's name is properly cased; SEC names are upper-case. */
export function displayName(d) {
  return d.market?.quote?.name || d.company?.name || d.symbol;
}

function quoteStrip(q) {
  const items = [
    ['Open', currency(q.open)],
    ['Day high', currency(q.high)],
    ['Day low', currency(q.low)],
    ['Prev close', currency(q.previousClose)],
    ['Volume', compactNumber(q.volume)],
  ].filter(([, v]) => v !== '—');
  if (items.length < 2) return '';
  return html`<dl class="quote-strip">${items.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
}

export function companyTabs(symbol, active) {
  const tabs = [
    ['company', 'Overview', ''],
    ['news', 'News & events', '/news'],
    ['documents', 'Reports & filings', '/documents'],
    ['financials', 'Financials', '/financials'],
    ['valuation', 'P/E & dividends', '/valuation'],
    ['compare', 'Market vs assets', '/compare'],
    ['research', 'Checklist', '/research'],
  ];
  return html`<nav class="company-tabs" aria-label="Company sections">
    ${tabs.map(([key, label, path]) => html`<a href="#/c/${symbol}${path}" class="${key === active ? 'active' : ''}" ${key === active ? html`aria-current="page"` : ''}>${label}</a>`)}
  </nav>`;
}

export function companyLoading(symbol) {
  return html`<div class="skeleton-page" aria-busy="true">
    <div class="company-header"><div class="company-id"><div class="ticker-badge">${symbol.slice(0, 4)}</div><div><div class="skeleton skeleton-line w-40"></div><div class="skeleton skeleton-title"></div></div></div></div>
    <div class="card skeleton skeleton-chart"></div>
    <div class="metric-grid">${Array.from({ length: 4 }, () => html`<div class="metric skeleton skeleton-metric"></div>`)}</div>
    <p class="visually-hidden" role="status">Loading ${symbol}…</p>
  </div>`;
}

export function legend(items) {
  return html`<div class="legend">${items.map(([label, color]) => html`<span><i class="legend-dot" style="background:${color}"></i>${label}</span>`)}</div>`;
}

export const compact = compactCurrency;
