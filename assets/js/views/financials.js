import { html, raw } from '../dom.js';
import { buildStatements, derivedRatios } from '../financials.js';
import { compactCurrency, compactNumber, currency, formatDate, percent } from '../format.js';
import { companyHeader, companyTabs } from './common.js';

function fmt(v, unit) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (unit === 'perShare') return currency(v, 2);
  if (unit === 'shares') return compactNumber(v);
  if (unit === 'percent') return `${v.toFixed(1)}%`;
  return compactCurrency(v);
}

/** Inline trend line; static markup built from numbers only. */
function sparkline(values) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v !== null && Number.isFinite(v));
  if (pts.length < 2) return '';
  const vs = pts.map(([, v]) => v);
  const min = Math.min(...vs);
  const max = Math.max(...vs);
  const n = values.length - 1 || 1;
  const d = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${((i / n) * 56 + 2).toFixed(1)},${(18 - ((v - min) / (max - min || 1)) * 14).toFixed(1)}`).join('');
  const up = vs[vs.length - 1] >= vs[0];
  return raw(`<svg class="spark ${up ? 'spark-up' : 'spark-down'}" width="60" height="20" viewBox="0 0 60 20" aria-hidden="true"><path d="${d}"/></svg>`);
}

function tone(change) {
  if (change === null || !Number.isFinite(change) || Math.abs(change) < 0.05) return 'flat';
  return change > 0 ? 'up' : 'down';
}

function statementTable(statements, ratios, period, device) {
  const { columns, groups } = statements;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const head = columns.map((t) => (period === 'annual' ? `FY ${iso(t).slice(0, 4)}` : formatDate(iso(t))));
  const compact = device === 'mobile';
  // On phones show the latest 3 periods; the full history scrolls on larger screens.
  const start = compact ? Math.max(0, columns.length - 3) : 0;
  const cols = head.slice(start);
  const row = (r, unit, change) => html`<tr>
      <th scope="row">${r.label}</th>
      ${r.values.slice(start).map((v) => html`<td class="num">${fmt(v, unit)}</td>`)}
      <td class="num">${change === undefined ? '' : html`<span class="tone-${tone(change)}">${change === null ? '—' : percent(change, { digits: 1 })}</span>`}</td>
      ${compact ? '' : html`<td class="spark-cell">${sparkline(r.values)}</td>`}
    </tr>`;
  return html`<div class="table-wrap"><table class="data-table fin-table">
    <thead><tr><th scope="col">${period === 'annual' ? 'Fiscal year' : 'Quarter ended'}</th>${cols.map((c) => html`<th scope="col" class="num">${c}</th>`)}<th scope="col" class="num">Change</th>${compact ? '' : html`<th scope="col">Trend</th>`}</tr></thead>
    ${groups.map((g) => html`<tbody><tr class="group-row"><th colspan="${cols.length + (compact ? 2 : 3)}" scope="colgroup">${g.title}</th></tr>${g.rows.map((r) => row(r, r.unit, r.change))}</tbody>`)}
    ${ratios.length ? html`<tbody><tr class="group-row"><th colspan="${cols.length + (compact ? 2 : 3)}" scope="colgroup">Calculated ratios</th></tr>${ratios.map((r) => row(r, r.unit, undefined))}</tbody>` : ''}
  </table></div>`;
}

export function financialsView(state) {
  const d = state.company.data;
  const device = state.device.device;
  const period = state.finPeriod;
  const statements = buildStatements(d.financials, { period });
  const ratios = derivedRatios(statements);
  const toggle = html`<div class="segmented" role="group" aria-label="Reporting period">
    <button type="button" class="segment ${period === 'annual' ? 'active' : ''}" aria-pressed="${period === 'annual'}" data-action="fin-period" data-period="annual">Annual</button>
    <button type="button" class="segment ${period === 'quarterly' ? 'active' : ''}" aria-pressed="${period === 'quarterly'}" data-action="fin-period" data-period="quarterly">Quarterly</button>
  </div>`;
  const body = statements.groups.length
    ? statementTable(statements, ratios, period, device)
    : html`<p class="notice">No ${period} XBRL facts were returned for this company. Try the other period, or open the reports directly.</p>`;
  return html`${companyHeader(d, { compact: true })}${companyTabs(d.symbol, 'financials')}
    <div class="section-head"><div><p class="eyebrow">Reported XBRL facts</p><h2 class="section-title">Financial statements</h2></div>${toggle}</div>
    <section class="card fin-card" aria-label="${period} financial statements">${body}
      <p class="muted small section-foot">Figures are as tagged in SEC filings, using the latest restatement of each period. Quarterly figures are discrete three-month amounts (derived from year-to-date totals where needed). A dash means the company didn't report that item under this tag for the period. ${statements.splitAdjusted ? 'Share counts and per-share figures are restated for stock splits. ' : ''}Change compares the latest period with the one before it${device === 'mobile' ? '; rotate or use a larger screen for the full history' : ''}. <a class="text-link" href="#/c/${d.symbol}/documents">Open the source reports</a></p>
    </section>`;
}
