import { html } from '../dom.js';
import { sortByFilingDate } from '../filings.js';
import { compactCurrency, compactNumber, currency, formatMarketTime, fractionPercent, multiple } from '../format.js';
import { icon } from '../icons.js';
import { companyHeader, companyTabs, metric, rangeControl } from './common.js';
import { filingRow, keyDocuments, nearbyFilings } from './filing-ui.js';

function priceCard(d, state) {
  const interaction = state.device.touch ? 'Press and drag to explore' : 'Hover or use ← → to explore';
  return html`<section class="card chart-card" aria-labelledby="priceTitle">
    <div class="card-head">
      <div><p class="eyebrow">Market history</p><h2 class="card-title" id="priceTitle">${d.symbol} price · ${state.range}</h2></div>
      <span class="hint">${interaction}</span>
    </div>
    <div id="priceStats" class="stat-strip" aria-live="polite"></div>
    <p id="priceStale" class="stale-note" role="status" hidden></p>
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
    ['sources', 'Reports & filings', 'Quarterly and annual reports, earnings releases', 'documents'],
    ['layers', 'Financial statements', 'Multi-year income, balance sheet and ratios', 'financials'],
    ['calendar', 'News & events', 'Company announcements and media coverage', 'news'],
    ['valuation', 'P/E & dividends', 'Historical valuation and distributions', 'valuation'],
    ['compare', 'Market cap vs assets', 'How valuation tracks the balance sheet', 'compare'],
    ['research', 'Research checklist', 'Work through the standard areas of analysis', 'research'],
  ];
  return html`<section class="action-list" aria-label="Research paths">
    ${items.map(
      ([ic, title, sub, view]) => html`<a class="list-item card-soft" href="#/c/${d.symbol}/${view}">
        <span class="list-icon">${icon(ic, { size: 20 })}</span>
        <span class="list-item-text"><span class="list-item-title">${title}</span><span class="list-item-sub">${sub}</span></span>
        ${icon('chevron', { size: 18 })}
      </a>`,
    )}
  </section>`;
}

function latestNews(d, limit) {
  const events = sortByFilingDate(d.filings).filter((f) => /^(8-K|6-K|10-K|10-Q|20-F|40-F)/i.test(String(f.form))).slice(0, limit);
  return html`<section class="card side-panel" aria-labelledby="latestNewsTitle">
    <div class="card-head"><div><p class="eyebrow">Latest announcements</p><h2 class="card-title" id="latestNewsTitle">News & events</h2></div><a class="text-link" href="#/c/${d.symbol}/news">All</a></div>
    ${events.length ? html`<ol class="event-list compact" role="list">${events.map((f) => filingRow(f))}</ol>` : html`<p class="muted small">No recent company announcements.</p>`}
  </section>`;
}

function keyDocs(d) {
  return html`<section class="card side-panel" aria-labelledby="keyDocsTitle">
    <div class="card-head"><div><p class="eyebrow">Primary sources</p><h2 class="card-title" id="keyDocsTitle">Key documents</h2></div><a class="text-link" href="#/c/${d.symbol}/documents">All reports</a></div>
    ${keyDocuments(d.filings)}
  </section>`;
}

const notice = html`<p class="notice">Calculated metrics combine reported SEC facts with market prices. They are research context, not investment recommendations.</p>`;

/**
 * Three deliberately different compositions:
 *  mobile  – single column, chart first, metrics then research paths
 *  tablet  – chart workspace with a sticky metrics/actions column
 *  desktop – wide chart workspace and announcements, sticky metrics + key documents column
 */
export function companyView(state) {
  const d = state.company.data;
  const device = state.device.device;
  const head = html`${companyHeader(d)}${companyTabs(d.symbol, 'company')}`;

  if (device === 'mobile') {
    return html`${head}
      <div class="layout layout-mobile">
        ${priceCard(d, state)}
        ${snapshot(d)}
        ${keyDocs(d)}
        ${latestNews(d, 4)}
        ${actions(d)}
        ${notice}
      </div>`;
  }
  if (device === 'tablet') {
    return html`${head}
      <div class="layout layout-split">
        <div class="layout-main">${priceCard(d, state)}${latestNews(d, 5)}${actions(d)}</div>
        <aside class="layout-side">${snapshot(d)}${keyDocs(d)}${notice}</aside>
      </div>`;
  }
  return html`${head}
    <div class="layout layout-split layout-desktop">
      <div class="layout-main">${priceCard(d, state)}<div class="action-grid">${actions(d)}</div>${latestNews(d, 6)}${notice}</div>
      <aside class="layout-side">${snapshot(d)}${keyDocs(d)}</aside>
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

export function priceContext(row, first, range, filings) {
  const change = first && first.close ? (row.close / first.close - 1) * 100 : null;
  return html`<div class="context">
    <div class="context-grid">
      <div class="mini"><span class="mini-label">Market time</span><span class="mini-value">${formatMarketTime(row.date)}</span></div>
      <div class="mini"><span class="mini-label">Close</span><span class="mini-value">${currency(row.close)}</span></div>
      <div class="mini"><span class="mini-label">Since ${range} start</span><span class="mini-value tone-${change > 0 ? 'up' : change < 0 ? 'down' : 'flat'}">${change == null ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(2)}%`}</span></div>
    </div>
    ${nearbyFilings(filings, row.date, 10)}
  </div>`;
}
