import { html } from '../dom.js';
import { icon } from '../icons.js';
import { errorBlock, loadingBlock, pageHeader, searchForm } from './common.js';

export function searchView(state) {
  const { query, status, results, error } = state.search;
  let body;
  if (status === 'loading') body = loadingBlock('Searching SEC registrants…');
  else if (status === 'error') body = errorBlock(error, 'retry-search');
  else if (!results.length) body = html`<div class="notice">No SEC-listed company matched “${query}”. Try a ticker symbol (for example <span class="mono">MSFT</span>) or a shorter name.</div>`;
  else
    body = html`<p class="muted small results-count">${results.length} ${results.length === 1 ? 'match' : 'matches'}</p>
      <ul class="result-list" role="list">
        ${results.map(
          (r) => html`<li><a class="list-item card-soft" href="#/c/${r.symbol}">
            <span class="ticker-badge small" aria-hidden="true">${String(r.symbol).slice(0, 4)}</span>
            <span class="list-item-text"><span class="list-item-title">${r.symbol}</span><span class="list-item-sub">${r.name}</span></span>
            ${icon('chevron', { size: 18 })}
          </a></li>`,
        )}
      </ul>`;

  return html`${pageHeader({ eyebrow: 'Search results', title: query ? `“${query}”` : 'Companies', back: { href: '#/', label: 'Home' } })}
    ${searchForm({ id: 'resultsSearch', value: query, size: 'medium' })}
    <div class="section">${body}</div>`;
}
