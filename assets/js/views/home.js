import { html } from '../dom.js';
import { icon } from '../icons.js';
import { quickPicks, searchForm } from './common.js';

const FEATURES = [
  ['compare', 'Market history', 'Scrub through price history from intraday to all-time and see what the company filed around any date.'],
  ['sources', 'Reports by quarter', 'Every 10-Q, 10-K and earnings release arranged by fiscal quarter, one click from the original document.'],
  ['layers', 'Financial statements', 'Multi-year income statement, balance sheet and ratios from SEC XBRL data.'],
  ['calendar', 'News & events', 'Material announcements from 8-K filings, labelled by type, with links to media coverage.'],
];

export function homeView(state) {
  const recent = state.recent;
  return html`
    <section class="hero card">
      <p class="eyebrow">Securities research · prototype</p>
      <h1 class="hero-title" tabindex="-1">Research. Understand.<br />Decide for yourself.</h1>
      <p class="hero-sub">Search a U.S. public company by ticker or name. Aperture organizes market data, SEC filings, financial statements, valuation context, dividends and company news, with every figure linked to its source.</p>
      ${searchForm({ id: 'heroSearch', placeholder: 'NVIDIA or NVDA', autofocus: state.focusSearch })}
      <div class="hero-picks"><span class="muted small">Try</span>${quickPicks(state.quickPicks)}</div>
    </section>

    ${recent.length
      ? html`<section class="section">
          <div class="section-head">
            <div><p class="eyebrow">Continue research</p><h2 class="section-title">Recently viewed</h2></div>
            <button type="button" class="btn btn-ghost btn-small" data-action="clear-recent">Clear</button>
          </div>
          <div class="recent-grid">
            ${recent.map(
              (r) => html`<a class="list-item card-soft" href="#/c/${r.symbol}">
                <span class="ticker-badge small" aria-hidden="true">${r.symbol.slice(0, 4)}</span>
                <span class="list-item-text"><span class="list-item-title">${r.symbol}</span><span class="list-item-sub">${r.name}</span></span>
                ${icon('chevron', { size: 18 })}
              </a>`,
            )}
          </div>
        </section>`
      : ''}

    <section class="section">
      <div class="section-head"><div><p class="eyebrow">What Aperture does</p><h2 class="section-title">One workspace for public-company research</h2></div></div>
      <div class="feature-grid">
        ${FEATURES.map(
          ([ic, title, body]) => html`<article class="feature card-soft">
            <div class="feature-icon">${icon(ic, { size: 22 })}</div>
            <h3>${title}</h3>
            <p class="muted">${body}</p>
          </article>`,
        )}
      </div>
    </section>
    <p class="disclaimer">Aperture is a research tool. Nothing here is investment advice or a recommendation to buy or sell any security.</p>`;
}
