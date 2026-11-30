import { html, safeUrl } from '../dom.js';
import { describeFiling, sortByFilingDate } from '../filings.js';
import { formatDate } from '../format.js';
import { newsLinks } from '../links.js';
import { companyHeader, companyTabs, loadingBlock } from './common.js';
import { filingRow, keyDocuments, linkGrid, TAG_LABELS } from './filing-ui.js';

export const NEWS_FILTERS = ['all', 'earnings', 'leadership', 'deals', 'alerts', 'reports'];

function headlines(state) {
  const n = state.news;
  if (n.status === 'unsupported') return '';
  let body;
  if (n.status === 'loading' || n.status === 'idle') body = loadingBlock('Loading headlines…');
  else if (n.status === 'error') body = html`<p class="muted small">Headlines are unavailable right now. Company announcements from SEC filings are listed below.</p>`;
  else if (!n.items.length) body = html`<p class="muted small">No recent headlines returned for this company.</p>`;
  else
    body = html`<ul class="headline-list" role="list">
      ${n.items.slice(0, 20).map((a) => {
        const href = safeUrl(a.url);
        if (!href) return '';
        return html`<li><a class="headline" href="${href}" target="_blank" rel="noopener noreferrer">
          <span class="headline-title">${a.title}</span>
          <span class="muted small">${[a.source, a.publishedAt ? formatDate(a.publishedAt, { time: false }) : null].filter(Boolean).join(' · ')}</span>
          ${a.summary ? html`<span class="headline-summary">${a.summary}</span>` : ''}
        </a></li>`;
      })}
    </ul>`;
  return html`<section class="card" aria-labelledby="headlinesTitle">
    <div class="card-head"><div><p class="eyebrow">Media coverage</p><h2 class="card-title" id="headlinesTitle">Latest headlines</h2></div></div>
    ${body}
  </section>`;
}

export function newsView(state) {
  const d = state.company.data;
  const device = state.device.device;
  const filter = state.newsFilter;
  const events = sortByFilingDate(d.filings).filter((f) => {
    const info = describeFiling(f);
    // Announcements = current reports + periodic reports; ownership/insider noise is in Reports.
    if (!/^(8-K|6-K|10-K|10-Q|20-F|40-F)/i.test(String(f.form))) return false;
    return filter === 'all' || info.tag === filter;
  });
  const counts = Object.fromEntries(
    NEWS_FILTERS.map((k) => [k, sortByFilingDate(d.filings).filter((f) => /^(8-K|6-K|10-K|10-Q|20-F|40-F)/i.test(String(f.form)) && (k === 'all' || describeFiling(f).tag === k)).length]),
  );

  const announcements = html`<section class="card" aria-labelledby="announceTitle">
    <div class="card-head"><div><p class="eyebrow">From SEC EDGAR</p><h2 class="card-title" id="announceTitle">Company announcements</h2></div><span class="tag">${events.length}</span></div>
    <div class="chip-row filter-row" role="group" aria-label="Filter announcements">
      ${NEWS_FILTERS.filter((k) => counts[k] || k === filter).map((k) => html`<button type="button" class="chip ${filter === k ? 'active' : ''}" aria-pressed="${filter === k}" data-action="news-filter" data-filter="${k}">${k === 'all' ? 'All' : TAG_LABELS[k]}<span class="chip-count">${counts[k]}</span></button>`)}
    </div>
    ${events.length ? html`<ol class="event-list" role="list">${events.slice(0, 30).map((f) => filingRow(f))}</ol>` : html`<p class="notice">No announcements in this category among the filings returned.</p>`}
    <p class="muted small section-foot">Material events must be reported on Form 8-K within four business days, which makes these filings the company's own primary-source news.</p>
  </section>`;

  const elsewhere = html`<section class="card" aria-labelledby="moreNewsTitle">
    <div class="card-head"><div><p class="eyebrow">Elsewhere</p><h2 class="card-title" id="moreNewsTitle">More news on ${d.symbol}</h2></div></div>
    ${linkGrid(newsLinks(d.symbol, d.company?.name))}
  </section>`;

  const docs = html`<section class="card" aria-labelledby="newsDocsTitle">
    <div class="card-head"><div><p class="eyebrow">Primary sources</p><h2 class="card-title" id="newsDocsTitle">Key documents</h2></div><a class="text-link" href="#/c/${d.symbol}/documents">All reports</a></div>
    ${keyDocuments(d.filings)}
  </section>`;

  const head = html`${companyHeader(d, { compact: true })}${companyTabs(d.symbol, 'news')}`;
  const intro = html`<div class="section-head"><div><p class="eyebrow">News & events</p><h2 class="section-title">What's happening at ${d.company?.name || d.symbol}</h2></div></div>`;
  if (device === 'mobile') return html`${head}${intro}<div class="layout layout-stack">${headlines(state)}${announcements}${docs}${elsewhere}</div>`;
  if (device === 'tablet') return html`${head}${intro}<div class="layout layout-stack">${headlines(state)}${announcements}<div class="layout-split-even">${docs}${elsewhere}</div></div>`;
  return html`${head}${intro}<div class="layout layout-split layout-desktop"><div class="layout-main">${headlines(state)}${announcements}</div><aside class="layout-side">${docs}${elsewhere}</aside></div>`;
}
