import { html } from '../dom.js';
import { compactCurrency, formatDate, multiple, percent } from '../format.js';
import { icon } from '../icons.js';
import { companyHeader, companyTabs, legend, rangeControl } from './common.js';

export const COMPARE_COLORS = { marketCap: '#e3c58e', assets: '#8fb0d4' };

export function compareView(state) {
  const d = state.company.data;
  const device = state.device.device;
  const mode = state.compareMode;
  const modeControl = html`<div class="segmented" role="group" aria-label="Value mode">
    <button type="button" class="segment ${mode === 'actual' ? 'active' : ''}" aria-pressed="${mode === 'actual'}" data-action="set-compare-mode" data-mode="actual">Actual value</button>
    <button type="button" class="segment ${mode === 'indexed' ? 'active' : ''}" aria-pressed="${mode === 'indexed'}" data-action="set-compare-mode" data-mode="indexed">Indexed growth</button>
  </div>`;

  const chartCard = html`<section class="card chart-card" aria-labelledby="compareTitle">
    <div class="card-head">
      <div><p class="eyebrow">Company value comparison</p><h2 class="card-title" id="compareTitle">Market cap vs total assets</h2></div>
      <span class="tag">${mode === 'actual' ? 'USD' : 'Index = 100'}</span>
    </div>
    <div class="card-toolbar">${modeControl}${legend([
      ['Market cap', COMPARE_COLORS.marketCap],
      ['Total assets', COMPARE_COLORS.assets],
    ])}</div>
    <div id="compareChart" class="chart-box chart-compare"></div>
    ${rangeControl(state.range, 'Comparison range')}
    <div id="compareContext" class="context-panel" aria-live="polite"></div>
  </section>`;

  const trendCard = html`<section class="card trend-card" aria-labelledby="trendTitle">
    <div class="card-head"><div><p class="eyebrow">Selected period · ${state.range}</p><h2 class="card-title" id="trendTitle">Trend analysis</h2></div></div>
    <div id="trendPanel" aria-live="polite"><div class="state-block"><span class="spinner" aria-hidden="true"></span>Loading range data…</div></div>
    <div class="button-row">
      <button type="button" class="btn btn-outline-gold" data-action="ask" data-prompt="compare-period">${icon('sparkle', { size: 16 })} Analyze this period</button>
      <a class="btn" href="#/c/${d.symbol}/valuation">P/E & dividends</a>
    </div>
  </section>`;

  const method = html`<p class="notice">For 1D, 1W and 1M, assets are held at the latest reported balance-sheet value while market cap moves with price. For longer ranges, each reported balance sheet is paired with the closest market price (within 10 days) and the shares outstanding reported on or before that date. Co-movement does not establish causation.</p>`;

  const head = html`${companyHeader(d, { compact: true })}${device === 'mobile' ? '' : companyTabs(d.symbol, 'compare')}`;
  if (device === 'desktop') {
    return html`${head}<div class="layout layout-split layout-desktop"><div class="layout-main">${chartCard}${method}</div><aside class="layout-side">${trendCard}</aside></div>`;
  }
  return html`${head}<div class="layout layout-stack">${chartCard}${trendCard}${method}</div>`;
}

export function compareContext(row) {
  const ratio = row.assets ? row.marketCap / row.assets : null;
  return html`<div class="context">
    <div class="context-grid four">
      <div class="mini"><span class="mini-label">Date</span><span class="mini-value">${formatDate(row.date)}</span></div>
      <div class="mini"><span class="mini-label">Market cap</span><span class="mini-value">${compactCurrency(row.marketCap)}</span></div>
      <div class="mini"><span class="mini-label">Total assets</span><span class="mini-value">${compactCurrency(row.assets)}</span></div>
      <div class="mini"><span class="mini-label">Market / assets</span><span class="mini-value">${multiple(ratio)}</span></div>
    </div>
    <div class="button-row">
      <button type="button" class="btn btn-outline-gold" data-action="ask" data-prompt="compare-date" data-date="${row.date}">${icon('sparkle', { size: 16 })} Ask about this date</button>
    </div>
  </div>`;
}

export function trendPanel(trend) {
  if (!trend) return html`<p class="muted">Not enough aligned observations to calculate a trend for this range. Try a longer range such as 5Y or 10Y.</p>`;
  const tone = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
  return html`<div class="metric-grid trend-grid">
      <div class="metric"><div class="metric-label">Market cap change</div><div class="metric-value tone-${tone(trend.marketCapChange)}">${percent(trend.marketCapChange)}</div></div>
      <div class="metric"><div class="metric-label">Asset change</div><div class="metric-value tone-${tone(trend.assetChange)}">${percent(trend.assetChange)}</div></div>
      <div class="metric"><div class="metric-label">Market / assets · start</div><div class="metric-value">${multiple(trend.ratioStart)}</div></div>
      <div class="metric"><div class="metric-label">Market / assets · end</div><div class="metric-value">${multiple(trend.ratioEnd)}</div></div>
    </div>
    <p class="trend-sentence">${trend.sentence}</p>`;
}
