import { html } from '../dom.js';
import { icon } from '../icons.js';
import { companyHeader, companyTabs } from './common.js';

/**
 * The standard equity research framework. Each path either opens a dedicated
 * screen or asks the evidence-grounded assistant for a summary.
 */
export const RESEARCH_PATHS = [
  { key: 'business', icon: 'building', title: 'Business', body: 'Business model, segments, industry and competition', prompt: 'business' },
  { key: 'growth', icon: 'growth', title: 'Growth', body: 'Revenue, earnings and cash-flow growth', prompt: 'growth' },
  { key: 'profitability', icon: 'margin', title: 'Profitability', body: 'Margins, returns and free cash flow', prompt: 'profitability' },
  { key: 'position', icon: 'layers', title: 'Financial position', body: 'Assets, cash, debt, obligations and dilution', view: 'compare' },
  { key: 'valuation', icon: 'valuation', title: 'Valuation', body: 'Market cap, P/E, market/assets and historical valuation', view: 'valuation' },
  { key: 'capital', icon: 'research', title: 'Ownership & capital', body: 'Shares, repurchases, dividends and ownership', view: 'valuation' },
  { key: 'risks', icon: 'shield', title: 'Risks', body: 'Company disclosures and financial/legal exposure', prompt: 'risks' },
  { key: 'developments', icon: 'calendar', title: 'Developments', body: 'Earnings, guidance, filings and corporate actions', view: 'sources' },
];

export function researchView(state) {
  const d = state.company.data;
  const mobile = state.device.device === 'mobile';
  return html`${companyHeader(d, { compact: true })}${mobile ? '' : companyTabs(d.symbol, 'research')}
    <div class="section-head section"><div><p class="eyebrow">Standard equity framework</p><h2 class="section-title">Research Map</h2></div></div>
    <div class="research-grid">
      ${RESEARCH_PATHS.map((p, i) => {
        const inner = html`<span class="research-index">${String(i + 1).padStart(2, '0')}</span>
          <span class="research-icon">${icon(p.icon, { size: 22 })}</span>
          <span class="research-title">${p.title}</span>
          <span class="research-body">${p.body}</span>
          <span class="research-cta">${p.view ? html`Open ${icon('chevron', { size: 14 })}` : html`${icon('sparkle', { size: 14 })} AI evidence summary`}</span>`;
        return p.view
          ? html`<a class="research-card card-soft" href="#/c/${d.symbol}/${p.view}">${inner}</a>`
          : html`<button type="button" class="research-card card-soft" data-action="ask" data-prompt="${p.prompt}">${inner}</button>`;
      })}
    </div>
    <p class="notice section">The Research Map organizes the standard areas of equity research. It does not judge whether research is complete or sufficient.</p>`;
}
