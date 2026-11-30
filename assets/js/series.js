/**
 * Pure data transformations used by the charts. No DOM access here so the
 * logic is unit-testable.
 */
import { PRICE_MATCH_TOLERANCE_DAYS, SHORT_RANGES } from './config.js';
import { isFiniteNumber, percentChange, toTime } from './format.js';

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
  const shares = instantSeries(financials?.sharesOutstanding);
  const assets = instantSeries(financials?.assets);
  const short = SHORT_RANGES.has(range);
  const rows = [];

  if (short) {
    const lastDate = history[history.length - 1].date;
    const sh = latestAtOrBefore(shares, lastDate)?.value ?? analytics?.sharesOutstanding;
    const av = latestAtOrBefore(assets, lastDate)?.value ?? analytics?.totalAssets;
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
      const p = nearestByTime(history, a.date, tolerance);
      const sh = latestAtOrBefore(shares, a.date);
      if (!p || !sh) continue;
      rows.push({ date: a.date, t: a.t, price: p.close, shares: sh.value, marketCap: p.close * sh.value, assets: a.value });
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
 * Years whose year-end has no price within tolerance are skipped instead of
 * being matched to a price years away.
 */
export function buildPESeries(rawHistory, financials) {
  const history = normalizeHistory(rawHistory);
  const shares = instantSeries(financials?.sharesOutstanding);
  const byEnd = new Map();
  for (const n of financials?.netIncome?.annual || []) {
    if (!n?.end || !isFiniteNumber(n.val)) continue;
    byEnd.set(n.end, n); // later filings restate earlier ones; keep the last seen
  }
  const tolerance = PRICE_MATCH_TOLERANCE_DAYS * DAY_MS;
  const out = [];
  for (const [end, n] of byEnd) {
    const income = Number(n.val);
    if (!(income > 0)) continue;
    const price = nearestByTime(history, end, tolerance);
    const sh = latestAtOrBefore(shares, end);
    if (!price || !sh) continue;
    const pe = (price.close * sh.value) / income;
    if (Number.isFinite(pe) && pe > 0 && pe < 500) out.push({ date: end, t: toTime(end), pe });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function dividendRows(metric, limit = 12) {
  const quarterly = metric?.quarterly || [];
  const source = quarterly.length ? quarterly : metric?.annual || [];
  const seen = new Map();
  for (const row of source) {
    if (!row?.end || !isFiniteNumber(row.val)) continue;
    seen.set(`${row.end}|${row.fp ?? ''}`, { ...row, t: toTime(row.end), val: Number(row.val) });
  }
  return {
    frequency: quarterly.length ? 'quarterly' : 'annual',
    rows: [...seen.values()].sort((a, b) => a.t - b.t).slice(-limit),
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
