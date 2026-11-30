import { html } from '../dom.js';
import { compactCurrency, compactNumber, currency, formatDate, fractionPercent, multiple } from '../format.js';
import { icon } from '../icons.js';
import { companyHeader, companyTabs, metric, rangeControl } from './common.js';

function priceCard(d, state) {
  const interaction = state.device.touch ? 'Press and drag to explore' : 'Hover or use ← → to explore';
  return html`<section class="card chart-card" aria-labelledby="priceTitle">
    <div class="card-head">
      <div><p class="eyebrow">Market history</p><h2 class="card-title" id="priceTitle">${d.symbol} price · ${state.range}</h2></div>
      <span class="hint">${interaction}</span>
    </div>
    <div id="priceStats" class="stat-strip" aria-live="polite"></div>
    <div id="priceChart" class="chart-box chart-price"></div>
    ${rangeControl(state.range, 'Price history range')}
    <div id="priceContext" class="context-panel" aria-live="polite"></div>
  </section>`;
}

function snapshot(d) {
  const a = d.analytics || {};
  return html`<section class="card snapshot" aria-labelledby="snapshotTitle">
    <div class="card-head">
      <div><p class="eyebrow">Company snapshot</p><h2 class="card-title" id="snapshotTitle">Key metrics</h2></div>
      <span class="tag">${d.market?.available ? 'Market + SEC' : 'SEC data'}</span>
    </div>
    <div class="metric-grid">
      ${metric({ label: 'Market cap', value: compactCurrency(a.marketCap), note: 'Price × reported shares' })}
      ${metric({ label: 'P/E', value: multiple(a.pe), note: a.peBasis || 'Unavailable' })}
      ${metric({ label: 'Dividend yield', value: fractionPercent(a.dividendYield), note: 'Annual dividend ÷ price' })}
      ${metric({ label: 'Total assets', value: compactCurrency(a.totalAssets), note: 'Latest balance sheet' })}
      ${metric({ label: 'Market / assets', value: multiple(a.marketToAssets), note: 'Descriptive ratio' })}
      ${metric({ label: 'Shares outstanding', value: compactNumber(a.sharesOutstanding), note: 'Latest reported' })}
    </div>
  </section>`;
}

function actions(d) {
  const items = [
    ['research', 'Research Map', 'Eight standard areas of equity research', `#/c/${d.symbol}/research`],
    ['compare', 'Market cap vs assets', 'How valuation tracks the balance sheet', `#/c/${d.symbol}/compare`],
    ['valuation', 'P/E & dividends', 'Historical valuation and distributions', `#/c/${d.symbol}/valuation`],
  ];
  return html`<section class="action-list" aria-label="Research paths">
    ${items.map(
      ([ic, title, sub, href]) => html`<a class="list-item card-soft" href="${href}">
        <span class="list-icon">${icon(ic, { size: 20 })}</span>
        <span class="list-item-text"><span class="list-item-title">${title}</span><span class="list-item-sub">${sub}</span></span>
        ${icon('chevron', { size: 18 })}
      </a>`,
    )}
    <button type="button" class="list-item card-soft ask-item" data-action="ask" data-prompt="summary">
      <span class="list-icon gold">${icon('sparkle', { size: 20 })}</span>
      <span class="list-item-text"><span class="list-item-title">Ask Aperture</span><span class="list-item-sub">Summarize the latest financial and valuation context</span></span>
      ${icon('chevron', { size: 18 })}
    </button>
  </section>`;
}

function latestFilings(d) {
  const filings = (d.filings || []).slice(0, 5);
  if (!filings.length) return '';
  return html`<section class="card side-panel" aria-labelledby="latestFilingsTitle">
    <div class="card-head"><div><p class="eyebrow">Latest filings</p><h2 class="card-title" id="latestFilingsTitle">From SEC EDGAR</h2></div><a class="text-link" href="#/c/${d.symbol}/sources">All</a></div>
    <ul class="compact-list" role="list">
      ${filings.map((f) => html`<li><span class="form-pill">${f.form}</span><span class="compact-list-text">${f.description || f.primaryDocument || 'SEC filing'}</span><span class="muted small nowrap">${formatDate(f.filingDate)}</span></li>`)}
    </ul>
  </section>`;
}

const notice = html`<p class="notice">Calculated metrics combine reported SEC facts with market prices. They are research context, not investment recommendations.</p>`;

/**
 * Three deliberately different compositions:
 *  mobile  – single column, chart first, metrics then research paths
 *  tablet  – chart workspace with a sticky metrics/actions column
 *  desktop – wide chart workspace, sticky side column with metrics, actions and filings
 */
export function companyView(state) {
  const d = state.company.data;
  const device = state.device.device;
  const head = html`${companyHeader(d)}${device === 'mobile' ? '' : companyTabs(d.symbol, 'company')}`;

  if (device === 'mobile') {
    return html`${head}
      <div class="layout layout-mobile">
        ${priceCard(d, state)}
        ${snapshot(d)}
        ${actions(d)}
        ${notice}
      </div>`;
  }
  if (device === 'tablet') {
    return html`${head}
      <div class="layout layout-split">
        <div class="layout-main">${priceCard(d, state)}${actions(d)}</div>
        <aside class="layout-side">${snapshot(d)}${notice}</aside>
      </div>`;
  }
  return html`${head}
    <div class="layout layout-split layout-desktop">
      <div class="layout-main">${priceCard(d, state)}<div class="action-grid">${actions(d)}</div>${notice}</div>
      <aside class="layout-side">${snapshot(d)}${latestFilings(d)}</aside>
    </div>`;
}

export function priceStats(summary, range) {
  if (!summary) return '';
  return html`
    <div class="stat"><span class="stat-label">${range} change</span><span class="stat-value tone-${summary.changePct > 0 ? 'up' : summary.changePct < 0 ? 'down' : 'flat'}">${summary.changePct == null ? '—' : `${summary.changePct > 0 ? '+' : ''}${summary.changePct.toFixed(2)}%`}</span></div>
    <div class="stat"><span class="stat-label">High</span><span class="stat-value">${currency(summary.high.close)}</span></div>
    <div class="stat"><span class="stat-label">Low</span><span class="stat-value">${currency(summary.low.close)}</span></div>
    <div class="stat"><span class="stat-label">Start</span><span class="stat-value">${currency(summary.first.close)}</span></div>`;
}

export function priceContext(row, first, range) {
  const change = first && first.close ? (row.close / first.close - 1) * 100 : null;
  return html`<div class="context">
    <div class="context-grid">
      <div class="mini"><span class="mini-label">Market time</span><span class="mini-value">${formatDate(row.date)}</span></div>
      <div class="mini"><span class="mini-label">Close</span><span class="mini-value">${currency(row.close)}</span></div>
      <div class="mini"><span class="mini-label">Since ${range} start</span><span class="mini-value tone-${change > 0 ? 'up' : change < 0 ? 'down' : 'flat'}">${change == null ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(2)}%`}</span></div>
    </div>
    <div class="button-row">
      <button type="button" class="btn btn-outline-gold" data-action="ask" data-prompt="date" data-date="${row.date}">${icon('sparkle', { size: 16 })} What happened here?</button>
      <button type="button" class="btn" data-action="ask" data-prompt="period">Analyze ${range}</button>
    </div>
  </div>`;
}
