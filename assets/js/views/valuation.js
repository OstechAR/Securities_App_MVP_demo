import { escapeHtml, html, raw } from '../dom.js';
import { compactCurrency, currency, formatDate, fractionPercent, multiple } from '../format.js';
import { annualFlows } from '../xbrl.js';
import { dividendRows } from '../series.js';
import { companyHeader, companyTabs, metric } from './common.js';

export function valuationView(state) {
  const d = state.company.data;
  const a = d.analytics || {};
  const device = state.device.device;
  let div = dividendRows(d.financials?.dividendPerShare, d.financials?.sharesOutstanding);
  // Some issuers stopped tagging a per-share dividend years ago; stale rows would pass as current history.
  const latest = div.rows[div.rows.length - 1];
  if (latest && Date.now() - latest.t > 2 * 365 * 86_400_000) div = { ...div, rows: [] };
  const adjusted = div.rows.some((r) => r.adjusted);
  // Some issuers don't tag a per-share dividend; fall back to cash dividends paid.
  const paid = annualFlows(d.financials?.dividendsPaid).filter((r) => r.val > 0);
  const lastPaid = paid[paid.length - 1];
  const estYield = a.dividendYield == null && lastPaid && a.marketCap ? lastPaid.val / a.marketCap : null;
  const estPerShare = a.dividendPerShareAnnual == null && lastPaid && a.sharesOutstanding ? lastPaid.val / a.sharesOutstanding : null;

  const metrics = html`<div class="metric-grid metric-grid-4">
    ${metric({ label: 'P/E', value: multiple(a.pe), note: a.peBasis || 'Unavailable' })}
    ${metric({ label: 'Annual dividend / share', value: currency(a.dividendPerShareAnnual ?? estPerShare), note: estPerShare != null ? 'Estimated: dividends paid ÷ shares' : 'Latest SEC annual fact' })}
    ${metric({ label: 'Dividend yield', value: fractionPercent(a.dividendYield ?? estYield), note: estYield != null ? 'Estimated: dividends paid ÷ market cap' : 'Annual dividend ÷ price' })}
    ${metric({ label: 'Payout ratio', value: fractionPercent(a.payoutRatio), note: 'Dividend/share ÷ annual EPS' })}
  </div>`;

  const peCard = html`<section class="card chart-card" aria-labelledby="peTitle">
    <div class="card-head"><div><p class="eyebrow">Historical valuation</p><h2 class="card-title" id="peTitle">Annual P/E context</h2></div><span class="tag">Calculated</span></div>
    <div id="peChart" class="chart-box chart-pe"></div>
    <div id="peContext" class="context-panel" aria-live="polite"></div>
    <p class="notice">Market cap near each fiscal year-end (within 10 days) divided by reported full-year net income, using share counts restated for stock splits. Loss-making years are omitted. This is a trailing context series, not a forward estimate.</p>
  </section>`;

  const divCard = html`<section class="card" aria-labelledby="divTitle">
    <div class="card-head"><div><p class="eyebrow">Cash distributions</p><h2 class="card-title" id="divTitle">Dividend history</h2></div>${div.rows.length ? html`<span class="tag">${div.frequency}</span>` : ''}</div>
    ${div.rows.length
      ? html`${dividendBars(div.rows)}${dividendTable(div.rows)}${adjusted ? html`<p class="muted small section-foot">Amounts before a stock split are restated to today's share count so periods are comparable.</p>` : ''}`
      : paid.length
        ? html`<p class="muted small">This issuer doesn't report a per-share dividend in its XBRL data. Total cash dividends paid by fiscal year:</p>${paidTable(paid.slice(-8))}`
        : html`<p class="notice">No dividend data was found in this issuer's SEC filings.</p>`}
  </section>`;

  const head = html`${companyHeader(d, { compact: true })}${companyTabs(d.symbol, 'valuation')}`;
  const intro = html`<div class="section-head section"><div><p class="eyebrow">Valuation & shareholder returns</p><h2 class="section-title">P/E & Dividends</h2></div></div>`;
  if (device === 'desktop') {
    return html`${head}${intro}${metrics}<div class="layout layout-split-even section"><div class="layout-main">${peCard}</div><div class="layout-side">${divCard}</div></div>`;
  }
  return html`${head}${intro}${metrics}<div class="layout layout-stack section">${peCard}${divCard}</div>`;
}

/** Static bar chart; small enough that plain SVG with percentage geometry is ideal. */
function dividendBars(rows) {
  const max = Math.max(...rows.map((r) => r.val)) || 1;
  const n = rows.length;
  const gap = 18 / n;
  const w = (100 - gap * (n - 1)) / n;
  const bars = rows
    .map((r, i) => {
      const h = (r.val / max) * 88;
      const x = i * (w + gap);
      return `<rect x="${x.toFixed(2)}%" y="${(100 - h).toFixed(2)}%" width="${w.toFixed(2)}%" height="${h.toFixed(2)}%" rx="2"><title>${escapeHtml(formatDate(r.end))}: ${escapeHtml(currency(r.val, 3))}</title></rect>`;
    })
    .join('');
  return html`<figure class="bar-chart" aria-label="Dividend per share, last ${n} periods">
    <svg width="100%" height="100%" preserveAspectRatio="none" role="presentation">${raw(bars)}</svg>
    <figcaption class="bar-caption"><span>${formatDate(rows[0].end)}</span><span>${formatDate(rows[n - 1].end)}</span></figcaption>
  </figure>`;
}

function dividendTable(rows) {
  return html`<div class="table-wrap"><table class="data-table">
    <thead><tr><th scope="col">Period end</th><th scope="col">Source</th><th scope="col" class="num">Per share</th></tr></thead>
    <tbody>${[...rows].reverse().map((r) => html`<tr><td>${formatDate(r.end)}</td><td>${r.derived ? 'Derived from year-to-date' : r.form || '—'}${r.adjusted ? ' · split-adjusted' : ''}</td><td class="num">${currency(r.val, 3)}</td></tr>`)}</tbody>
  </table></div>`;
}

function paidTable(rows) {
  return html`<div class="table-wrap"><table class="data-table">
    <thead><tr><th scope="col">Fiscal year ended</th><th scope="col" class="num">Dividends paid</th></tr></thead>
    <tbody>${[...rows].reverse().map((r) => html`<tr><td>${formatDate(r.end)}</td><td class="num">${compactCurrency(r.val)}</td></tr>`)}</tbody>
  </table></div>`;
}
