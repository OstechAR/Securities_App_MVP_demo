import { html } from '../dom.js';
import { icon } from '../icons.js';
import { currency, percent } from '../format.js';
import { formatCountdown, seasonInfo, valuePortfolio } from '../training.js';
import { quickPicks, searchForm } from './common.js';
import { activePortfolio } from './training.js';

const FEATURES = [
  ['compare', 'Market history', 'Scrub through price history from intraday to all-time and see what the company filed around any date.'],
  ['sources', 'Reports by quarter', 'Every 10-Q, 10-K and earnings release arranged by fiscal quarter, one click from the original document.'],
  ['layers', 'Financial statements', 'Multi-year income statement, balance sheet and ratios from SEC XBRL data.'],
  ['calendar', 'News & events', 'Material announcements from 8-K filings, labelled by type, with links to media coverage.'],
];

function trainingPromo(state) {
  if (!state.training?.data) return '';
  const season = seasonInfo();
  const p = activePortfolio(state.training);
  const v = valuePortfolio(p, state.training.prices);
  const started = p.trades.length > 0;
  return html`<a class="promo card" href="#/training">
    <span class="promo-icon">${icon('growth', { size: 24 })}</span>
    <span class="promo-text">
      <span class="eyebrow">Training zone · Season ${season.number}</span>
      <span class="promo-title">${started ? `${p.name}: ${currency(v.total)} (${percent(v.plPct)})` : 'Practise with $100,000 of virtual cash'}</span>
      <span class="muted small">${started ? 'Check your holdings and place practice orders at real market prices.' : 'Assemble a dummy portfolio and see how it would perform on the real market. No real money.'} Resets in ${formatCountdown(season.msLeft)}.</span>
    </span>
    ${icon('chevron', { size: 20 })}
  </a>`;
}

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

    ${trainingPromo(state)}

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
