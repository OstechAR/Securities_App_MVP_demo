import { html, safeUrl } from '../dom.js';
import { filingCategory, latestOf } from '../filings.js';
import { icon } from '../icons.js';
import { companyHeader, companyTabs } from './common.js';

/**
 * Standard equity research framework as a checklist. Every area points to
 * where the evidence lives: a screen in the app or a specific section of the
 * latest SEC report.
 */
export const RESEARCH_AREAS = [
  { key: 'business', icon: 'building', title: 'Business', body: 'Business model, segments, customers, industry and competition', doc: ['annual', '10-K Item 1 · Business'], view: null },
  { key: 'growth', icon: 'growth', title: 'Growth', body: 'Revenue, earnings and cash-flow growth over several years', view: ['financials', 'Financial statements'] },
  { key: 'profitability', icon: 'margin', title: 'Profitability', body: 'Margins, returns on assets and equity, cash generation', view: ['financials', 'Margins & ratios'] },
  { key: 'position', icon: 'layers', title: 'Financial position', body: 'Assets, liabilities, cash, debt and how the market values them', view: ['compare', 'Market vs assets'], doc: ['quarterly', 'Latest balance sheet (10-Q)'] },
  { key: 'valuation', icon: 'valuation', title: 'Valuation', body: 'Market cap, P/E history, market / assets', view: ['valuation', 'P/E & dividends'] },
  { key: 'capital', icon: 'research', title: 'Ownership & capital', body: 'Share count, dividends, buybacks, insider and 5% holders', view: ['documents', 'Ownership filings'], doc: ['proxy', 'Proxy statement'] },
  { key: 'risks', icon: 'shield', title: 'Risks', body: 'Risk factors, legal proceedings and auditor matters', doc: ['annual', '10-K Item 1A · Risk factors'] },
  { key: 'developments', icon: 'calendar', title: 'Developments', body: 'Earnings releases, guidance, leadership changes and deals', view: ['news', 'News & events'] },
];

export function researchView(state) {
  const d = state.company.data;
  const done = state.checklist;
  const count = RESEARCH_AREAS.filter((a) => done[a.key]).length;
  const pct = Math.round((count / RESEARCH_AREAS.length) * 100);
  return html`${companyHeader(d, { compact: true })}${companyTabs(d.symbol, 'research')}
    <div class="section-head"><div><p class="eyebrow">Standard equity framework</p><h2 class="section-title">Research checklist</h2></div>
      ${count ? html`<button type="button" class="btn btn-ghost btn-small" data-action="checklist-reset">Reset</button>` : ''}</div>
    <div class="progress card-soft" role="group" aria-label="Research progress">
      <div class="progress-text"><strong>${count} of ${RESEARCH_AREAS.length}</strong> areas reviewed for ${d.symbol}</div>
      <div class="progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Areas reviewed"><span style="width:${pct}%"></span></div>
    </div>
    <ul class="research-grid" role="list">
      ${RESEARCH_AREAS.map((a, i) => {
        const docFiling = a.doc ? latestOf(d.filings, (f) => filingCategory(f.form) === a.doc[0]) : null;
        const docHref = safeUrl(docFiling?.url);
        const checked = Boolean(done[a.key]);
        return html`<li class="research-card card-soft ${checked ? 'is-done' : ''}">
          <span class="research-index">${String(i + 1).padStart(2, '0')}</span>
          <span class="research-icon">${icon(a.icon, { size: 22 })}</span>
          <h3 class="research-title">${a.title}</h3>
          <p class="research-body">${a.body}</p>
          <div class="research-links">
            ${a.view ? html`<a class="text-link" href="#/c/${d.symbol}/${a.view[0]}">${a.view[1]} ${icon('chevron', { size: 13 })}</a>` : ''}
            ${docHref ? html`<a class="text-link" href="${docHref}" target="_blank" rel="noopener noreferrer">${a.doc[1]} ${icon('external', { size: 13 })}</a>` : ''}
          </div>
          <label class="check">
            <input type="checkbox" data-change="checklist" data-key="${a.key}" ${checked ? 'checked' : ''} />
            <span>Reviewed</span>
          </label>
        </li>`;
      })}
    </ul>
    <p class="notice section">The checklist records which standard areas you've reviewed. It is saved on this device only and does not judge whether research is complete or sufficient.</p>`;
}
