/**
 * Cleans the SEC XBRL facts returned by the API into series that are safe to
 * chart and tabulate. Written against real responses, which have quirks the
 * UI must not pass through:
 *
 *  - `annual` means "reported in a 10-K", so it also holds single quarters.
 *  - `quarterly` mixes three-month figures with fiscal-year-to-date totals.
 *  - The same period is reported again in later filings (restatements).
 *  - Share counts and per-share figures are NOT adjusted for later stock
 *    splits, while market prices are. Mixing them understates history by the
 *    split ratio (10× for a 10-for-1 split).
 *  - Cover-page share counts are dated weeks after the period they belong to.
 */
import { isFiniteNumber, toTime } from './format.js';

const DAY = 86_400_000;

const allRows = (metric) => [...(metric?.annual || []), ...(metric?.quarterly || []), ...(metric?.instants || [])];

function clean(row) {
  if (!row || !row.end || !isFiniteNumber(row.val)) return null;
  const t = toTime(row.end);
  if (!Number.isFinite(t)) return null;
  const s = row.start ? toTime(row.start) : NaN;
  return { end: row.end, t, start: row.start || null, s, days: Number.isFinite(s) ? Math.round((t - s) / DAY) + 1 : null, val: Number(row.val), form: row.form || '', fp: row.fp || '', filed: row.filed ? toTime(row.filed) : 0 };
}

/** One row per key; the most recently filed version wins (restatements). */
function dedupe(rows, key) {
  const map = new Map();
  for (const r of rows) {
    const k = key(r);
    const prev = map.get(k);
    if (!prev || r.filed >= prev.filed) map.set(k, r);
  }
  return [...map.values()].sort((a, b) => a.t - b.t);
}

const isYear = (r) => r.days !== null && r.days >= 350 && r.days <= 380;
const isQuarter = (r) => r.days !== null && r.days >= 80 && r.days <= 100;
const isYtd = (r) => r.days !== null && r.days > 100 && r.days < 350;

/** Balance-sheet style facts (a value at a date). */
export function instantRows(metric) {
  return dedupe(allRows(metric).map(clean).filter((r) => r && r.days === null), (r) => r.end);
}

/** Full fiscal-year totals only. */
export function annualFlows(metric) {
  return dedupe(allRows(metric).map(clean).filter((r) => r && isYear(r)), (r) => r.end);
}

/**
 * Discrete three-month figures. Uses reported quarters where they exist,
 * otherwise derives them from year-to-date totals (Q2 = 6M − Q1, …) and the
 * fourth quarter from the annual total (Q4 = FY − 9M).
 */
export function quarterFlows(metric) {
  const rows = allRows(metric).map(clean).filter(Boolean);
  const quarters = dedupe(rows.filter(isQuarter), (r) => r.end);
  const have = (t) => quarters.some((q) => Math.abs(q.t - t) <= 10 * DAY);
  const cumulative = dedupe(rows.filter((r) => isYtd(r) || isYear(r)), (r) => `${r.start}|${r.end}`);
  const derived = [];
  for (const c of cumulative) {
    if (have(c.t)) continue;
    // The previous cumulative figure of the same fiscal year, or the first quarter itself.
    const priors = [...cumulative, ...quarters].filter((p) => Math.abs(p.s - c.s) <= 10 * DAY && p.t < c.t - 60 * DAY);
    const prior = priors.sort((a, b) => b.t - a.t)[0];
    if (!prior || c.t - prior.t > 110 * DAY) continue;
    derived.push({ ...c, val: c.val - prior.val, days: Math.round((c.t - prior.t) / DAY), derived: true });
  }
  return dedupe([...quarters, ...derived], (r) => r.end);
}

const SPLIT_RATIOS = [1.5, 2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 30, 40, 50];

function splitFactor(ratio) {
  for (const r of SPLIT_RATIOS) {
    if (Math.abs(ratio / r - 1) <= 0.035) return r;
    if (Math.abs(ratio * r - 1) <= 0.035) return 1 / r; // reverse split
  }
  return null;
}

/**
 * Stock splits inferred from the share count jumping by a clean ratio between
 * consecutive reports. Returns [{ t, factor }] where shares on or after `t`
 * are `factor` × the earlier basis.
 */
export function detectSplits(metric) {
  const rows = instantRows(metric);
  const splits = [];
  for (let i = 1; i < rows.length; i += 1) {
    if (!(rows[i - 1].val > 0) || rows[i].t - rows[i - 1].t > 200 * DAY) continue;
    const factor = splitFactor(rows[i].val / rows[i - 1].val);
    if (factor) splits.push({ t: rows[i].t, after: rows[i - 1].t, factor });
  }
  return splits;
}

/** Multiplier that restates a value dated `t` onto today's share basis. */
export function splitMultiplier(splits, t) {
  let m = 1;
  for (const s of splits) if (t < s.t) m *= s.factor;
  return m;
}

/** Share counts restated to the current share basis: [{ date, t, value }]. */
export function adjustedShares(metric) {
  const splits = detectSplits(metric);
  return instantRows(metric).map((r) => ({ date: r.end, t: r.t, value: r.val * splitMultiplier(splits, r.t) }));
}

/** Per-share rows (EPS, dividends) restated to the current share basis. */
export function adjustPerShare(rows, splits) {
  return rows.map((r) => {
    // Figures filed after the split (including later restatements of old periods)
    // are already on the new basis; only figures filed before it need restating.
    const m = splits.reduce((acc, s) => ((r.filed ? r.filed < s.t : r.t <= s.after) ? acc * s.factor : acc), 1);
    return m === 1 ? r : { ...r, val: r.val / m, adjusted: true };
  });
}

/** Cover-page share count for a period: the first count dated after the period end. */
export function sharesForPeriod(shares, periodEnd, maxDays = 110) {
  let best = null;
  for (const s of shares) {
    if (s.t < periodEnd - 10 * DAY) continue;
    if (s.t > periodEnd + maxDays * DAY) break;
    best = s;
    break;
  }
  if (best) return best;
  // Otherwise the latest count before the period end.
  for (const s of shares) {
    if (s.t <= periodEnd) best = s;
    else break;
  }
  return best;
}
