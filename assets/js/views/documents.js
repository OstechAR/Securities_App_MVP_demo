import { html, safeUrl } from '../dom.js';
import { FILING_FILTERS, describeFiling, filingCategory, filingIndexUrl, reportsByPeriod, sortByFilingDate } from '../filings.js';
import { formatDate } from '../format.js';
import { icon } from '../icons.js';
import { researchLinks } from '../links.js';
import { companyHeader, companyTabs } from './common.js';
import { externalLink, keyDocuments, linkGrid } from './filing-ui.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function cell(slot, quarter) {
  if (!slot.report && !slot.release) return html`<span class="muted small">—</span>`;
  const report = slot.report;
  const href = safeUrl(report?.url);
  const release = safeUrl(slot.release?.url);
  return html`<div class="period-cell">
    ${report
      ? html`${href ? html`<a class="period-main" href="${href}" target="_blank" rel="noopener noreferrer">${quarter === 4 ? 'Annual report' : 'Quarterly report'}</a>` : html`<span class="period-main">${report.form}</span>`}
        <span class="muted small">${report.form} · ${formatDate(report.reportDate)}</span>`
      : ''}
    ${release ? html`<a class="period-sub" href="${release}" target="_blank" rel="noopener noreferrer">${slot.release.likelyEarnings ? 'Likely earnings release' : 'Earnings release'} ${icon('external', { size: 12 })}</a>` : ''}
    ${report && filingIndexUrl(report) ? html`<a class="period-sub" href="${filingIndexUrl(report)}" target="_blank" rel="noopener noreferrer">Exhibits & XBRL</a>` : ''}
  </div>`;
}

function periodGrid(d, device) {
  const { fyeMonth, years } = reportsByPeriod(d.filings, d.company);
  const title = html`<div class="card-head"><div><p class="eyebrow">Periodic reports</p><h2 class="card-title" id="periodTitle">Reports by fiscal quarter</h2></div>${fyeMonth ? html`<span class="tag">FY ends ${MONTHS[fyeMonth - 1]}</span>` : ''}</div>`;
  if (!years.length) {
    return html`<section class="card" aria-labelledby="periodTitle">${title}<p class="notice">Report periods weren't included with the filings returned, so reports can't be arranged by quarter. Use the filing list below.</p></section>`;
  }
  const qLabel = (q) => (q === 4 ? 'Q4 · Annual' : `Q${q}`);
  const inferred = (d.filings || []).some((f) => f.likelyEarnings);
  if (device === 'mobile') {
    return html`<section class="card" aria-labelledby="periodTitle">${title}
      <div class="fy-list">${years.map((y) => html`<div class="fy-block"><h3 class="fy-title">Fiscal ${y.fy}</h3>
        <ul class="fy-quarters" role="list">${[1, 2, 3, 4].map((q) => html`<li><span class="fy-q">${qLabel(q)}</span>${cell(y.quarters[q], q)}</li>`)}</ul></div>`)}</div>
      <p class="muted small section-foot">Q4 results are reported in the annual report (10-K); there is no separate Q4 10-Q.</p>
    </section>`;
  }
  return html`<section class="card" aria-labelledby="periodTitle">${title}
    <div class="table-wrap"><table class="data-table period-table">
      <thead><tr><th scope="col">Fiscal year</th>${[1, 2, 3, 4].map((q) => html`<th scope="col">${qLabel(q)}</th>`)}</tr></thead>
      <tbody>${years.map((y) => html`<tr><th scope="row">FY ${y.fy}</th>${[1, 2, 3, 4].map((q) => html`<td>${cell(y.quarters[q], q)}</td>`)}</tr>`)}</tbody>
    </table></div>
    <p class="muted small section-foot">Q4 results are reported in the annual report (10-K); there is no separate Q4 10-Q. ${inferred ? 'Earnings releases are inferred: the 8-K filed with, or just before, each report. Open the document to confirm.' : 'Earnings releases are 8-K filings (Item 2.02) matched to the quarter they report.'}</p>
  </section>`;
}

function filingList(d, state) {
  const { filter, limit, query } = state.filings;
  const all = sortByFilingDate(d.filings);
  const q = query.trim().toLowerCase();
  const filtered = all.filter((f) => (filter === 'all' || filingCategory(f.form) === filter) && (!q || `${f.form} ${describeFiling(f).title} ${f.description || ''}`.toLowerCase().includes(q)));
  const shown = filtered.slice(0, limit);
  const counts = Object.fromEntries(FILING_FILTERS.map(([k]) => [k, k === 'all' ? all.length : all.filter((f) => filingCategory(f.form) === k).length]));
  return html`<section class="card" aria-labelledby="filingsTitle">
    <div class="card-head"><div><p class="eyebrow">All filings</p><h2 class="card-title" id="filingsTitle">Original documents</h2></div><span class="tag">${filtered.length}</span></div>
    <div class="filter-bar">
      <label class="visually-hidden" for="filingQuery">Search filings</label>
      <div class="combobox filter-search">${icon('search', { size: 16 })}<input id="filingQuery" type="search" value="${query}" placeholder="Search forms and descriptions" data-input="filing-query" autocomplete="off" /></div>
      <div class="chip-row" role="group" aria-label="Filter filings by type">
        ${FILING_FILTERS.filter(([k]) => counts[k] || k === filter).map(([k, label]) => html`<button type="button" class="chip ${filter === k ? 'active' : ''}" aria-pressed="${filter === k}" data-action="filings-filter" data-filter="${k}">${label}<span class="chip-count">${counts[k]}</span></button>`)}
      </div>
    </div>
    ${shown.length
      ? html`<ul class="filing-list" role="list">
          ${shown.map((f) => {
            const info = describeFiling(f);
            const href = safeUrl(f.url);
            const index = filingIndexUrl(f);
            return html`<li class="filing">
              <span class="form-pill">${f.form}</span>
              <span class="filing-text">
                ${href ? html`<a class="filing-title" href="${href}" target="_blank" rel="noopener noreferrer">${info.title}</a>` : html`<span class="filing-title">${info.title}</span>`}
                <span class="muted small">${info.formLabel !== info.title ? `${info.formLabel} · ` : ''}Filed ${formatDate(f.filingDate)}${f.reportDate && filingCategory(f.form) !== 'current' ? ` · period ${formatDate(f.reportDate)}` : ''}</span>
              </span>
              <span class="filing-actions">${href ? externalLink(href, 'Open', 'btn btn-small') : ''}${index ? externalLink(index, 'Index', 'btn btn-small btn-ghost') : ''}</span>
            </li>`;
          })}
        </ul>`
      : html`<p class="notice">No filings match.</p>`}
    ${filtered.length > shown.length ? html`<button type="button" class="btn btn-block" data-action="filings-more">Show more (${filtered.length - shown.length} remaining)</button>` : ''}
  </section>`;
}

function dataSources(d) {
  return html`<section class="card" aria-labelledby="dataSourcesTitle">
    <div class="card-head"><div><p class="eyebrow">Verification</p><h2 class="card-title" id="dataSourcesTitle">Data sources</h2></div></div>
    <ul class="compact-list" role="list">
      <li><span class="compact-list-text"><strong>SEC Company Facts</strong><br /><span class="muted small">XBRL facts behind financials, shares and dividends</span></span>${externalLink(d.sources?.secCompanyFacts, 'Open')}</li>
      <li><span class="compact-list-text"><strong>SEC Submissions</strong><br /><span class="muted small">Registrant metadata and filing history</span></span>${externalLink(d.sources?.secSubmissions, 'Open')}</li>
      ${d.market?.available ? html`<li><span class="compact-list-text"><strong>${d.market.provider || 'Market data'}</strong><br /><span class="muted small">Quotes and price history</span></span>${externalLink(d.sources?.marketProvider, 'Open')}</li>` : ''}
    </ul>
  </section>`;
}

export function documentsView(state) {
  const d = state.company.data;
  const device = state.device.device;
  const head = html`${companyHeader(d, { compact: true })}${companyTabs(d.symbol, 'documents')}`;
  const intro = html`<div class="section-head"><div><p class="eyebrow">Reports & filings</p><h2 class="section-title">Documents</h2></div></div>`;
  const key = html`<section class="card" aria-labelledby="keyDocsTitle"><div class="card-head"><div><p class="eyebrow">Start here</p><h2 class="card-title" id="keyDocsTitle">Key documents</h2></div></div>${keyDocuments(d.filings)}</section>`;
  const more = html`<section class="card" aria-labelledby="researchLinksTitle"><div class="card-head"><div><p class="eyebrow">Go deeper</p><h2 class="card-title" id="researchLinksTitle">SEC & market tools</h2></div></div>${linkGrid(researchLinks(d.symbol, d.company?.name, d.company?.cik))}</section>`;
  if (device === 'desktop') {
    return html`${head}${intro}<div class="layout layout-split layout-desktop"><div class="layout-main">${periodGrid(d, device)}${filingList(d, state)}</div><aside class="layout-side">${key}${more}${dataSources(d)}</aside></div>`;
  }
  return html`${head}${intro}<div class="layout layout-stack">${key}${periodGrid(d, device)}${filingList(d, state)}${device === 'tablet' ? html`<div class="layout-split-even">${more}${dataSources(d)}</div>` : html`${more}${dataSources(d)}`}</div>`;
}
