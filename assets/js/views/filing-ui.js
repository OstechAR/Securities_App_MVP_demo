import { html, safeUrl } from '../dom.js';
import { describeFiling, filingIndexUrl, filingsNear, isEarningsRelease, latestOf, filingCategory } from '../filings.js';
import { formatDate } from '../format.js';
import { icon } from '../icons.js';

export const TAG_LABELS = { earnings: 'Earnings', leadership: 'Leadership', deals: 'Deals', alerts: 'Alert', reports: 'Report', other: 'Filing' };

export function externalLink(url, label, cls = 'text-link') {
  const href = safeUrl(url);
  return href ? html`<a class="${cls}" href="${href}" target="_blank" rel="noopener noreferrer">${label} ${icon('external', { size: 13 })}</a>` : '';
}

/** One filing as a news-style row: tag, headline, form, date, document + index links. */
export function filingRow(f, { showTag = true } = {}) {
  const info = describeFiling(f);
  const doc = safeUrl(f.url);
  const index = filingIndexUrl(f);
  return html`<li class="event">
    <div class="event-date"><span>${formatDate(f.filingDate)}</span></div>
    <div class="event-body">
      <div class="event-meta">
        ${showTag ? html`<span class="tag-pill tag-${info.tag}">${TAG_LABELS[info.tag]}</span>` : ''}
        <span class="form-pill">${f.form}</span>
        ${f.reportDate && filingCategory(f.form) !== 'current' ? html`<span class="muted small">Period ${formatDate(f.reportDate)}</span>` : ''}
      </div>
      ${doc ? html`<a class="event-title" href="${doc}" target="_blank" rel="noopener noreferrer">${info.title}</a>` : html`<span class="event-title">${info.title}</span>`}
      ${info.extra.length ? html`<p class="muted small">Also: ${info.extra.join(' · ')}</p>` : ''}
      ${info.inferred ? html`<p class="muted small">Inferred from timing: filed just before the quarterly or annual report. Open the document to confirm.</p>` : ''}
      <div class="event-links">
        ${doc ? externalLink(doc, 'Document') : ''}
        ${index ? externalLink(index, 'All exhibits & XBRL') : ''}
      </div>
    </div>
  </li>`;
}

/** Filings made around a chart date — the evidence that replaced the AI prompt. */
export function nearbyFilings(filings, date, days = 10) {
  const near = filingsNear(filings, date, days).slice(0, 4);
  if (!near.length) return html`<p class="muted small nearby-empty">No SEC filings within ${days} days of this date.</p>`;
  return html`<div class="nearby">
    <p class="nearby-title">${icon('sources', { size: 14 })} Filed within ${days} days</p>
    <ul class="nearby-list" role="list">
      ${near.map((f) => {
        const info = describeFiling(f);
        const href = safeUrl(f.url);
        const body = html`<span class="form-pill">${f.form}</span><span class="nearby-text">${info.title}</span><span class="muted small nowrap">${formatDate(f.filingDate)}</span>`;
        return html`<li>${href ? html`<a href="${href}" target="_blank" rel="noopener noreferrer">${body}</a>` : html`<div>${body}</div>`}</li>`;
      })}
    </ul>
  </div>`;
}

/** Latest key documents: annual, quarterly, earnings release, proxy. */
export function keyDocuments(filings) {
  const docs = [
    ['Latest annual report', latestOf(filings, (f) => filingCategory(f.form) === 'annual')],
    ['Latest quarterly report', latestOf(filings, (f) => filingCategory(f.form) === 'quarterly')],
    [filings?.some((f) => f.likelyEarnings) ? 'Latest earnings release (likely)' : 'Latest earnings release', latestOf(filings, isEarningsRelease)],
    ['Latest proxy statement', latestOf(filings, (f) => filingCategory(f.form) === 'proxy')],
  ].filter(([, f]) => f);
  if (!docs.length) return html`<p class="muted small">No periodic reports were returned for this company.</p>`;
  return html`<ul class="doc-list" role="list">
    ${docs.map(([label, f]) => {
      const href = safeUrl(f.url);
      const index = filingIndexUrl(f);
      return html`<li class="doc">
        <span class="doc-icon">${icon('sources', { size: 18 })}</span>
        <span class="doc-text"><span class="doc-label">${label}</span><span class="muted small">${f.form} · ${f.reportDate && filingCategory(f.form) !== 'current' ? `period ended ${formatDate(f.reportDate)} · ` : ''}filed ${formatDate(f.filingDate)}</span></span>
        <span class="doc-actions">${href ? externalLink(href, 'Open', 'btn btn-small') : ''}${index ? externalLink(index, 'Index', 'btn btn-small btn-ghost') : ''}</span>
      </li>`;
    })}
  </ul>`;
}

export function linkGrid(links) {
  return html`<ul class="link-grid" role="list">
    ${links.map((l) => {
      const href = safeUrl(l.url);
      return href
        ? html`<li><a class="link-card" href="${href}" target="_blank" rel="noopener noreferrer"><span class="link-card-title">${l.label} ${icon('external', { size: 13 })}</span><span class="muted small">${l.note}</span></a></li>`
        : '';
    })}
  </ul>`;
}
