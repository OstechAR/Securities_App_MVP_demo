/**
 * Pure helpers that turn the SEC filing list into research structures:
 * readable headlines, categories, fiscal-period mapping of periodic reports,
 * and "what was filed around this date". No DOM access (unit-tested).
 *
 * Filing fields used: form, filingDate, reportDate?, items?, description?,
 * primaryDocument?, url?, accessionNumber?
 */
import { toTime } from './format.js';

const DAY = 86_400_000;

/** SEC Form 8-K item codes → plain-English event. */
export const EIGHT_K_ITEMS = {
  '1.01': 'Entered a material agreement',
  '1.02': 'Terminated a material agreement',
  '1.03': 'Bankruptcy or receivership',
  '1.04': 'Mine safety disclosure',
  '1.05': 'Material cybersecurity incident',
  '2.01': 'Completed an acquisition or disposition',
  '2.02': 'Quarterly / annual results (earnings release)',
  '2.03': 'New material financial obligation',
  '2.04': 'Triggering event on a financial obligation',
  '2.05': 'Exit or restructuring costs',
  '2.06': 'Material impairment',
  '3.01': 'Delisting notice or listing-rule issue',
  '3.02': 'Unregistered sale of equity securities',
  '3.03': 'Change to shareholder rights',
  '4.01': 'Change of auditor',
  '4.02': 'Prior financial statements no longer reliable',
  '5.01': 'Change in control',
  '5.02': 'Director or officer change / compensation',
  '5.03': 'Bylaw or fiscal-year change',
  '5.07': 'Shareholder vote results',
  '5.08': 'Shareholder director nominations',
  '7.01': 'Regulation FD disclosure (investor communication)',
  '8.01': 'Other material event',
};

const ITEM_TAGS = {
  '2.02': 'earnings',
  '5.02': 'leadership',
  '5.01': 'leadership',
  '1.01': 'deals',
  '1.02': 'deals',
  '2.01': 'deals',
  '1.03': 'alerts',
  '1.05': 'alerts',
  '2.06': 'alerts',
  '3.01': 'alerts',
  '4.01': 'alerts',
  '4.02': 'alerts',
};

export const FORM_LABELS = {
  '10-K': 'Annual report',
  '10-K/A': 'Annual report (amended)',
  '10-Q': 'Quarterly report',
  '10-Q/A': 'Quarterly report (amended)',
  '20-F': 'Annual report (foreign issuer)',
  '40-F': 'Annual report (Canadian issuer)',
  '6-K': 'Current report (foreign issuer)',
  '8-K': 'Current report',
  '8-K/A': 'Current report (amended)',
  'DEF 14A': 'Proxy statement',
  'DEFA14A': 'Additional proxy material',
  '4': 'Insider transaction',
  '3': 'Initial insider ownership',
  '5': 'Annual insider ownership',
  '144': 'Proposed insider sale',
  'SC 13G': 'Passive 5%+ ownership',
  'SC 13G/A': 'Passive 5%+ ownership (amended)',
  'SC 13D': 'Active 5%+ ownership',
  'SC 13D/A': 'Active 5%+ ownership (amended)',
  'S-8': 'Employee stock plan registration',
  'S-3': 'Shelf registration',
  '424B2': 'Securities offering prospectus',
  '11-K': 'Employee plan annual report',
  'SD': 'Specialized disclosure',
};

export const FILING_FILTERS = [
  ['all', 'All'],
  ['annual', 'Annual'],
  ['quarterly', 'Quarterly'],
  ['current', '8-K'],
  ['proxy', 'Proxy'],
  ['ownership', 'Ownership'],
  ['other', 'Other'],
];

const upper = (form) => String(form || '').toUpperCase().trim();

export function filingCategory(form) {
  const f = upper(form);
  if (/^(10-K|20-F|40-F)/.test(f)) return 'annual';
  if (/^10-Q/.test(f)) return 'quarterly';
  if (/^(8-K|6-K)/.test(f)) return 'current';
  if (/^(DEF|DEFA|DEFM|DEFR|PRE)\s?14/.test(f)) return 'proxy';
  if (/^(3|4|5|144)(\/A)?$/.test(f) || /^SC 13|^SCHEDULE 13/.test(f)) return 'ownership';
  return 'other';
}

export function parseItems(items) {
  if (!items) return [];
  const list = Array.isArray(items) ? items : String(items).split(/[,;\s]+/);
  return list.map((s) => String(s).trim()).filter((s) => /^\d\.\d{2}$/.test(s));
}

/** Human headline, category tag and item list for one filing. */
export function describeFiling(f) {
  const form = upper(f.form);
  const items = parseItems(f.items);
  const meaningful = items.filter((i) => i !== '9.01');
  let title;
  let tag = 'other';
  if (f.likelyEarnings && !meaningful.length) {
    return { title: 'Likely earnings release', tag: 'earnings', items: [], extra: [], formLabel: FORM_LABELS[form] || form, inferred: true };
  }
  if (meaningful.length) {
    title = EIGHT_K_ITEMS[meaningful[0]] || `Item ${meaningful[0]}`;
    tag = meaningful.map((i) => ITEM_TAGS[i]).find(Boolean) || 'other';
  } else {
    title = FORM_LABELS[form] || f.description || f.primaryDocument || 'SEC filing';
    if (filingCategory(form) === 'annual' || filingCategory(form) === 'quarterly') tag = 'reports';
  }
  const extra = meaningful.slice(1).map((i) => EIGHT_K_ITEMS[i]).filter(Boolean);
  return { title, tag, items: meaningful, extra, formLabel: FORM_LABELS[form] || form };
}

/** Folder index for a filing (all exhibits, XBRL, financial-report viewer). */
export function filingIndexUrl(f) {
  const url = String(f?.url || '');
  const m = url.match(/^(https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/)/);
  return m ? m[1] : null;
}

export function sortByFilingDate(filings) {
  return [...(filings || [])].filter((f) => Number.isFinite(toTime(f?.filingDate))).sort((a, b) => toTime(b.filingDate) - toTime(a.filingDate));
}

export function latestOf(filings, predicate) {
  return sortByFilingDate(filings).find(predicate) || null;
}

export const isEarningsRelease = (f) => /^8-K/.test(upper(f.form)) && (parseItems(f.items).includes('2.02') || Boolean(f.likelyEarnings));

/**
 * When the API doesn't pass 8-K item codes, earnings releases can't be
 * identified for certain. This marks the 8-K filed closest to (and at most
 * ten days before) each quarterly or annual report as a *likely* earnings
 * release, which is how most companies time them. Filings that do carry item
 * codes are never touched.
 */
export function annotateFilings(filings) {
  if (!Array.isArray(filings)) return [];
  const list = filings.filter((f) => f && typeof f === 'object');
  if (list.some((f) => parseItems(f.items).length)) return list;
  const likely = new Set();
  for (const report of list) {
    const cat = filingCategory(report.form);
    if (cat !== 'annual' && cat !== 'quarterly') continue;
    const filed = toTime(report.filingDate);
    if (!Number.isFinite(filed)) continue;
    let best = null;
    for (const f of list) {
      if (!/^8-K$/.test(upper(f.form))) continue;
      const t = toTime(f.filingDate);
      if (!Number.isFinite(t) || t > filed || filed - t > 10 * DAY) continue;
      if (!best || t > toTime(best.filingDate)) best = f;
    }
    if (best) likely.add(best);
  }
  return list.map((f) => (likely.has(f) ? { ...f, likelyEarnings: true } : f));
}

/** Filings filed within ±`days` of `date`, nearest first. */
export function filingsNear(filings, date, days = 7) {
  const t = toTime(date);
  if (!Number.isFinite(t)) return [];
  return (filings || [])
    .map((f) => ({ f, d: Math.abs(toTime(f.filingDate) - t) }))
    .filter(({ d }) => Number.isFinite(d) && d <= days * DAY)
    .sort((a, b) => a.d - b.d)
    .map(({ f }) => f);
}

/** Fiscal year-end month (1-12): company metadata "MMDD", else latest 10-K report date. */
export function fiscalYearEndMonth(company, filings) {
  const fye = String(company?.fiscalYearEnd || '');
  if (/^\d{4}$/.test(fye)) {
    const m = Number(fye.slice(0, 2));
    if (m >= 1 && m <= 12) return m;
  }
  const annual = latestOf(filings, (f) => filingCategory(f.form) === 'annual' && f.reportDate);
  const t = toTime(annual?.reportDate);
  return Number.isFinite(t) ? new Date(t).getUTCMonth() + 1 : null;
}

/** Map a period-end date to { fy, quarter } given the fiscal year-end month. */
export function fiscalPeriod(reportDate, fyeMonth) {
  const t = toTime(reportDate);
  if (!Number.isFinite(t) || !fyeMonth) return null;
  const d = new Date(t);
  // A period ending in the first days of a month (e.g. 52/53-week years) belongs to the prior month.
  const shifted = new Date(t - (d.getUTCDate() <= 7 ? 8 * DAY : 0));
  const month = shifted.getUTCMonth() + 1;
  const monthsAfterFye = (month - fyeMonth + 12) % 12; // 0 at year end
  const quarter = monthsAfterFye === 0 ? 4 : Math.min(4, Math.max(1, Math.round(monthsAfterFye / 3)));
  const monthsToFye = (12 - monthsAfterFye) % 12;
  const fyEnd = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + monthsToFye, 1));
  return { fy: fyEnd.getUTCFullYear(), quarter };
}

/**
 * Periodic reports by fiscal year → quarter:
 *   { fy, quarters: { 1: { report, release }, ..., 4: { report (10-K), release } } }
 * Earnings releases (8-K item 2.02) are assigned to the most recent quarter
 * that ended within 100 days before the release.
 */
export function reportsByPeriod(filings, company, maxYears = 5) {
  const fyeMonth = fiscalYearEndMonth(company, filings);
  if (!fyeMonth) return { fyeMonth: null, years: [] };
  const years = new Map();
  const slot = (fy, q) => {
    if (!years.has(fy)) years.set(fy, { fy, quarters: { 1: {}, 2: {}, 3: {}, 4: {} } });
    return years.get(fy).quarters[q];
  };
  const periodEnds = [];
  for (const f of sortByFilingDate(filings).reverse()) {
    const cat = filingCategory(f.form);
    if ((cat !== 'annual' && cat !== 'quarterly') || !f.reportDate) continue;
    const p = fiscalPeriod(f.reportDate, fyeMonth);
    if (!p) continue;
    const quarter = cat === 'annual' ? 4 : p.quarter;
    const s = slot(p.fy, quarter);
    s.report = f; // later filings (amendments) replace earlier ones
    periodEnds.push({ t: toTime(f.reportDate), fy: p.fy, quarter });
  }
  for (const f of filings || []) {
    if (!isEarningsRelease(f)) continue;
    const t = toTime(f.filingDate);
    const candidates = periodEnds.filter((p) => p.t < t && t - p.t <= 100 * DAY).sort((a, b) => b.t - a.t);
    if (candidates[0]) {
      const s = slot(candidates[0].fy, candidates[0].quarter);
      if (!s.release || toTime(s.release.filingDate) > t) s.release = f;
    }
  }
  return {
    fyeMonth,
    years: [...years.values()].sort((a, b) => b.fy - a.fy).slice(0, maxYears),
  };
}
