/**
 * Builds the multi-period financial statements table from the XBRL metrics
 * the API returns under `financials`, using the cleaned series from xbrl.js
 * (full fiscal years only, discrete quarters, restatements resolved, share
 * and per-share figures restated for stock splits). Unknown metrics are still
 * shown with a readable label so new API fields appear without code changes.
 */
import { adjustPerShare, adjustedShares, annualFlows, detectSplits, instantRows, quarterFlows, sharesForPeriod } from './xbrl.js';

const DAY = 86_400_000;

/** key → [label, group, unit]  unit: usd | perShare | shares */
const KNOWN = {
  revenue: ['Revenue', 'income', 'usd'],
  revenues: ['Revenue', 'income', 'usd'],
  costOfRevenue: ['Cost of revenue', 'income', 'usd'],
  grossProfit: ['Gross profit', 'income', 'usd'],
  researchAndDevelopment: ['Research & development', 'income', 'usd'],
  operatingExpenses: ['Operating expenses', 'income', 'usd'],
  operatingIncome: ['Operating income', 'income', 'usd'],
  netIncome: ['Net income', 'income', 'usd'],
  eps: ['EPS (basic)', 'income', 'perShare'],
  epsBasic: ['EPS (basic)', 'income', 'perShare'],
  dilutedEps: ['EPS (diluted)', 'income', 'perShare'],
  epsDiluted: ['EPS (diluted)', 'income', 'perShare'],
  assets: ['Total assets', 'balance', 'usd'],
  currentAssets: ['Current assets', 'balance', 'usd'],
  cash: ['Cash & equivalents', 'balance', 'usd'],
  cashAndEquivalents: ['Cash & equivalents', 'balance', 'usd'],
  liabilities: ['Total liabilities', 'balance', 'usd'],
  currentLiabilities: ['Current liabilities', 'balance', 'usd'],
  debt: ['Debt due within a year', 'balance', 'usd'],
  longTermDebt: ['Long-term debt', 'balance', 'usd'],
  equity: ["Shareholders' equity", 'balance', 'usd'],
  stockholdersEquity: ["Shareholders' equity", 'balance', 'usd'],
  operatingCashFlow: ['Operating cash flow', 'cashflow', 'usd'],
  capitalExpenditures: ['Capital expenditures', 'cashflow', 'usd'],
  capex: ['Capital expenditures', 'cashflow', 'usd'],
  freeCashFlow: ['Free cash flow', 'cashflow', 'usd'],
  dividendsPaid: ['Dividends paid', 'cashflow', 'usd'],
  shareRepurchases: ['Share repurchases', 'cashflow', 'usd'],
  sharesOutstanding: ['Shares outstanding', 'shares', 'shares'],
  dividendPerShare: ['Dividend per share', 'shares', 'perShare'],
};

export const GROUPS = [
  ['income', 'Income statement'],
  ['balance', 'Balance sheet'],
  ['cashflow', 'Cash flow'],
  ['shares', 'Shares & distributions'],
  ['other', 'Other reported facts'],
];

function humanize(key) {
  return key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
}

export function metricInfo(key) {
  if (KNOWN[key]) {
    const [label, group, unit] = KNOWN[key];
    return { key, label, group, unit };
  }
  const unit = /pershare|eps/i.test(key) ? 'perShare' : /shares/i.test(key) ? 'shares' : 'usd';
  return { key, label: humanize(key), group: 'other', unit };
}

/** A metric is a balance (instant) when its facts have no start date. */
function isInstant(metric) {
  const sample = [...(metric?.instants || []), ...(metric?.annual || []), ...(metric?.quarterly || [])].find((r) => r && r.end);
  return Boolean(sample) && !sample.start;
}

/**
 * Returns { columns: [t...], groups: [{ key, title, rows: [{ key, label, unit, values, change }] }], splitAdjusted }
 * values align to columns (oldest → newest); `change` is newest vs previous column, in percent.
 */
export function buildStatements(financials, { period = 'annual', limit } = {}) {
  const max = limit ?? (period === 'annual' ? 5 : 8);
  const fin = financials && typeof financials === 'object' ? financials : {};
  const splits = detectSplits(fin.sharesOutstanding);
  const shares = adjustedShares(fin.sharesOutstanding);
  const flowsOf = period === 'annual' ? annualFlows : quarterFlows;

  const prepared = Object.entries(fin)
    .filter(([, m]) => m && typeof m === 'object')
    .map(([key, metric]) => {
      const info = metricInfo(key);
      const instant = isInstant(metric);
      let data = instant ? instantRows(metric) : flowsOf(metric);
      if (!instant && info.unit === 'perShare') data = adjustPerShare(data, splits);
      return { info, instant, data };
    });

  // Columns are fiscal period ends, taken from flow metrics (income, cash flow).
  const ends = [];
  for (const m of prepared) if (!m.instant) for (const r of m.data) ends.push(r.t);
  if (!ends.length) for (const m of prepared) for (const r of m.data) ends.push(r.t);
  ends.sort((a, b) => b - a);
  const columns = [];
  for (const t of ends) {
    if (columns.some((c) => Math.abs(c - t) <= 20 * DAY)) continue;
    columns.push(t);
    if (columns.length === max) break;
  }
  columns.sort((a, b) => a - b);

  const seen = new Set();
  const rows = [];
  let splitAdjusted = false;
  for (const { info, data } of prepared) {
    if (seen.has(info.label) || !data.length) continue;
    const values = columns.map((c) => {
      if (info.key === 'sharesOutstanding') return sharesForPeriod(shares, c)?.value ?? null;
      let best = null;
      for (const r of data) if (Math.abs(r.t - c) <= 10 * DAY && (!best || r.filed >= best.filed)) best = r;
      if (best?.adjusted) splitAdjusted = true;
      return best ? best.val : null;
    });
    if (values.every((v) => v === null)) continue;
    seen.add(info.label);
    const n = values.length;
    const prev = values[n - 2];
    const last = values[n - 1];
    // Change relative to the magnitude of the prior value, so a smaller loss reads as an improvement.
    const change = n >= 2 && prev !== null && last !== null && prev !== 0 ? ((last - prev) / Math.abs(prev)) * 100 : null;
    rows.push({ ...info, values, change });
  }
  if (splits.length && rows.some((r) => r.key === 'sharesOutstanding')) splitAdjusted = true;
  const order = Object.keys(KNOWN);
  rows.sort((a, b) => (order.indexOf(a.key) + 1 || 999) - (order.indexOf(b.key) + 1 || 999));
  const groups = GROUPS.map(([key, title]) => ({ key, title, rows: rows.filter((r) => r.group === key) })).filter((g) => g.rows.length);
  return { columns, groups, splitAdjusted };
}

/** Ratios derived from whichever statement rows exist. Values align to columns. */
export function derivedRatios(statements) {
  const find = (...keys) => statements.groups.flatMap((g) => g.rows).find((r) => keys.includes(r.key));
  const ni = find('netIncome');
  const rev = find('revenue', 'revenues');
  const assets = find('assets');
  const liab = find('liabilities');
  const equity = find('equity', 'stockholdersEquity');
  const op = find('operatingIncome');
  const gp = find('grossProfit');
  const ocf = find('operatingCashFlow');
  const div = (a, b, scale = 1) => (a && b ? a.values.map((v, i) => (v !== null && b.values[i] ? (v / b.values[i]) * scale : null)) : null);
  const out = [
    ['Gross margin', div(gp, rev, 100), 'percent'],
    ['Operating margin', div(op, rev, 100), 'percent'],
    ['Net margin', div(ni, rev, 100), 'percent'],
    ['Return on assets', div(ni, assets, 100), 'percent'],
    ['Return on equity', div(ni, equity, 100), 'percent'],
    ['Liabilities / assets', div(liab, assets, 100), 'percent'],
    ['Cash conversion (operating cash flow ÷ net income)', div(ocf, ni, 100), 'percent'],
  ];
  return out.filter(([, values]) => values && values.some((v) => v !== null && Number.isFinite(v))).map(([label, values, unit]) => ({ label, values, unit }));
}
