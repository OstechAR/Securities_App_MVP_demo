/**
 * Pure data transformations used by the charts. No DOM access here so the
 * logic is unit-testable.
 */
import { PRICE_MATCH_TOLERANCE_DAYS, SHORT_RANGES } from './config.js';
import { hasTime, isFiniteNumber, percentChange, toTime } from './format.js';
import { adjustPerShare, adjustedShares, annualFlows, detectSplits, instantRows, quarterFlows, sharesForPeriod } from './xbrl.js';

const DAY_MS = 86_400_000;

const pointTime = (p) => toTime(p?.datetime ?? p?.date);

/** Normalize raw price history into sorted, finite chart rows. */
export function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((p) => isFiniteNumber(p?.close))
    .map((p) => ({ date: p.datetime ?? p.date, t: pointTime(p), close: Number(p.close) }))
    .filter((p) => Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t);
}

const RANGE_DAYS = { '1W': 7, '1M': 31, '1Y': 366, '5Y': 5 * 365.25 + 1, '10Y': 10 * 365.25 + 1 };

/**
 * Turn a /api/market-history response into chart rows for `range`.
 *
 * The API sizes responses by bar count, not by time, so "1D" arrives with
 * several sessions and "1Y" with about seventeen months. Rows are trimmed to
 * the window the label promises. Weekly and monthly bars are dated at the
 * start of their period but carry the period's closing price, so they are
 * re-dated to the period end; otherwise a fiscal year-end would be matched to
 * the following month's close.
 */
export function prepareHistory(response, range, now = Date.now()) {
  let rows = normalizeHistory(response?.history);
  if (!rows.length) return rows;
  const interval = String(response?.interval || '');
  if (interval === '1month' || interval === '1week') {
    rows = rows.map((r) => {
      const d = new Date(r.t);
      const end = interval === '1month' ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0) : r.t + 4 * DAY_MS;
      const t = Math.min(end, Math.max(r.t, now));
      return { ...r, t, date: new Date(t).toISOString().slice(0, 10) };
    });
  }
  const last = rows[rows.length - 1];
  if (range === '1D') {
    // The most recent trading session only.
    const day = String(last.date).slice(0, 10);
    const session = rows.filter((r) => String(r.date).slice(0, 10) === day);
    return session.length >= 2 || !hasTime(last.date) ? session : rows;
  }
  const days = RANGE_DAYS[range];
  if (!days) return rows;
  const trimmed = rows.filter((r) => r.t >= last.t - days * DAY_MS);
  return trimmed.length >= 2 ? trimmed : rows;
}

/** Collapse an XBRL metric into a date-sorted, de-duplicated series. */
export function instantSeries(metric) {
  const rows = metric?.instants?.length ? metric.instants : [...(metric?.quarterly || []), ...(metric?.annual || [])];
  const byDate = new Map();
  for (const row of rows) {
    if (!row?.end || !isFiniteNumber(row.val)) continue;
    const t = toTime(row.end);
    if (!Number.isFinite(t)) continue;
    byDate.set(row.end, { date: row.end, t, value: Number(row.val), raw: row });
  }
  return [...byDate.values()].sort((a, b) => a.t - b.t);
}

/** Latest observation on or before `date`; null if none exists (never looks ahead). */
export function latestAtOrBefore(series, date) {
  const t = toTime(date);
  let out = null;
  for (const row of series || []) {
    if (row.t <= t) out = row;
    else break;
  }
  return out;
}

/** Nearest observation to `date`, rejected if further than `toleranceMs`. */
export function nearestByTime(rows, date, toleranceMs = Infinity) {
  if (!rows?.length) return null;
  const t = toTime(date);
  if (!Number.isFinite(t)) return null;
  let lo = 0;
  let hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  let best = rows[lo];
  if (lo > 0 && Math.abs(rows[lo - 1].t - t) <= Math.abs(best.t - t)) best = rows[lo - 1];
  return Math.abs(best.t - t) <= toleranceMs ? best : null;
}

export function summarizeHistory(rows) {
  if (!rows?.length) return null;
  let high = rows[0];
  let low = rows[0];
  for (const r of rows) {
    if (r.close > high.close) high = r;
    if (r.close < low.close) low = r;
  }
  const first = rows[0];
  const last = rows[rows.length - 1];
  return { first, last, high, low, change: last.close - first.close, changePct: percentChange(first.close, last.close) };
}

/**
 * Market cap vs total assets.
 *  - Short ranges: assets are held at the latest reported balance and market
 *    cap moves with price.
 *  - Longer ranges: one observation per reporting period, aligning the
 *    reported assets/shares with the closest market price.
 */
export function buildCompareSeries(rawHistory, financials, analytics, range) {
  const history = normalizeHistory(rawHistory);
  if (!history.length) return { rows: [], short: SHORT_RANGES.has(range), reason: 'no-history' };
  // Share counts are restated for stock splits so they match split-adjusted prices.
  const shares = adjustedShares(financials?.sharesOutstanding);
  const assets = instantRows(financials?.assets);
  const short = SHORT_RANGES.has(range);
  const rows = [];

  if (short) {
    const lastT = history[history.length - 1].t;
    const sh = latestAtOrBefore(shares, lastT)?.value ?? analytics?.sharesOutstanding;
    const av = [...assets].reverse().find((a) => a.t <= lastT)?.val ?? analytics?.totalAssets;
    if (!isFiniteNumber(sh) || !isFiniteNumber(av)) return { rows: [], short, reason: 'no-fundamentals' };
    for (const p of history) {
      rows.push({ date: p.date, t: p.t, price: p.close, shares: Number(sh), marketCap: p.close * sh, assets: Number(av) });
    }
  } else {
    const start = history[0].t;
    const end = history[history.length - 1].t;
    const tolerance = PRICE_MATCH_TOLERANCE_DAYS * DAY_MS;
    for (const a of assets) {
      if (a.t < start - tolerance || a.t > end + tolerance) continue;
      const p = nearestByTime(history, a.t, tolerance);
      const sh = sharesForPeriod(shares, a.t);
      if (!p || !sh) continue;
      rows.push({ date: a.end, t: a.t, price: p.close, shares: sh.value, marketCap: p.close * sh.value, assets: a.val });
    }
  }
  return { rows, short, reason: rows.length < 2 ? 'insufficient-overlap' : null };
}

export function indexRows(rows, keys) {
  if (!rows.length) return rows;
  const base = Object.fromEntries(keys.map((k) => [k, rows[0][k]]));
  return rows.map((r) => {
    const next = { ...r };
    for (const k of keys) next[k] = base[k] ? (r[k] / base[k]) * 100 : null;
    return next;
  });
}

export function compareTrend(rows) {
  if (!rows || rows.length < 2) return null;
  const a = rows[0];
  const b = rows[rows.length - 1];
  const mc = percentChange(a.marketCap, b.marketCap);
  const ac = percentChange(a.assets, b.assets);
  return {
    marketCapChange: mc,
    assetChange: ac,
    ratioStart: a.assets ? a.marketCap / a.assets : null,
    ratioEnd: b.assets ? b.marketCap / b.assets : null,
    sentence: trendSentence(mc, ac),
  };
}

export function trendSentence(marketCapChange, assetChange) {
  if (marketCapChange == null || assetChange == null) return 'Insufficient data to describe the relationship over this period.';
  const diff = marketCapChange - assetChange;
  if (Math.abs(diff) < 2) return 'Market capitalization and reported total assets changed at broadly similar rates over the selected period.';
  return diff > 0
    ? 'Market capitalization increased faster (or declined less) than reported total assets during the selected period.'
    : 'Reported total assets increased faster (or declined less) than market capitalization during the selected period.';
}

/**
 * Historical annual P/E: market cap near fiscal year-end / annual net income.
 * Only full fiscal years count (10-K data also contains single quarters),
 * share counts are split-adjusted, and years whose year-end has no price
 * within tolerance are skipped rather than matched to a distant price.
 */
export function buildPESeries(rawHistory, financials) {
  const history = normalizeHistory(rawHistory);
  const shares = adjustedShares(financials?.sharesOutstanding);
  const tolerance = PRICE_MATCH_TOLERANCE_DAYS * DAY_MS;
  const out = [];
  for (const n of annualFlows(financials?.netIncome)) {
    if (!(n.val > 0)) continue;
    const price = nearestByTime(history, n.t, tolerance);
    const sh = sharesForPeriod(shares, n.t);
    if (!price || !sh) continue;
    const pe = (price.close * sh.value) / n.val;
    if (Number.isFinite(pe) && pe > 0 && pe < 500) out.push({ date: n.end, t: n.t, pe });
  }
  return out;
}

/**
 * Dividend per share by period, restated for stock splits. Prefers discrete
 * quarters (year-to-date totals are converted), falling back to fiscal years.
 */
export function dividendRows(metric, sharesMetric, limit = 12) {
  const splits = detectSplits(sharesMetric);
  const quarters = quarterFlows(metric);
  const source = quarters.length >= 2 ? quarters : annualFlows(metric);
  return {
    frequency: quarters.length >= 2 ? 'quarterly' : 'annual',
    rows: adjustPerShare(source, splits).filter((r) => r.val >= 0).slice(-limit),
  };
}

/** "Nice" axis ticks (1, 2, 2.5, 5 × 10^n). */
export function niceTicks(min, max, count = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) {
    const pad = Math.abs(min) * 0.05 || 1;
    min -= pad;
    max += pad;
  }
  const span = max - min;
  const rough = span / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough) ?? 10 * mag;
  const start = Math.ceil(min / step) * step;
  const ticks = [];
  for (let v = start; v <= max + step * 1e-9; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}
