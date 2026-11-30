/**
 * Builds the multi-period financial statements table from the XBRL metrics
 * the API returns under `financials`. Unknown metrics are still shown (with a
 * readable label) so new API fields appear without code changes.
 */
import { isFiniteNumber, toTime } from './format.js';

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
  epsDiluted: ['EPS (diluted)', 'income', 'perShare'],
  assets: ['Total assets', 'balance', 'usd'],
  currentAssets: ['Current assets', 'balance', 'usd'],
  cash: ['Cash & equivalents', 'balance', 'usd'],
  cashAndEquivalents: ['Cash & equivalents', 'balance', 'usd'],
  liabilities: ['Total liabilities', 'balance', 'usd'],
  currentLiabilities: ['Current liabilities', 'balance', 'usd'],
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

function rowsFor(metric, period) {
  if (!metric || typeof metric !== 'object') return [];
  const source = period === 'annual' ? metric.annual?.length ? metric.annual : (metric.instants || []).filter((r) => /^(10-K|20-F|40-F)/.test(r?.form || '') || r?.fp === 'FY') : metric.quarterly?.length ? metric.quarterly : metric.instants || [];
  return source
    .filter((r) => r?.end && isFiniteNumber(r.val) && Number.isFinite(toTime(r.end)))
    .map((r) => ({ end: r.end, t: toTime(r.end), val: Number(r.val) }));
}

/** Pick period columns: the most common reporting dates across metrics. */
function pickColumns(series, limit) {
  const all = [];
  for (const rows of series) for (const r of rows) all.push(r.t);
  all.sort((a, b) => b - a);
  const cols = [];
  for (const t of all) {
    if (cols.some((c) => Math.abs(c - t) <= 10 * DAY)) continue;
    cols.push(t);
    if (cols.length === limit) break;
  }
  return cols.sort((a, b) => a - b);
}

/**
 * Returns { columns: [t...], groups: [{ key, title, rows: [{ key, label, unit, values: [v|null], change }] }] }
 * values align to columns (oldest → newest); `change` is newest vs previous column, in percent.
 */
export function buildStatements(financials, { period = 'annual', limit } = {}) {
  const max = limit ?? (period === 'annual' ? 5 : 8);
  const entries = Object.entries(financials || {}).map(([key, metric]) => [metricInfo(key), rowsFor(metric, period)]);
  const withData = entries.filter(([, rows]) => rows.length);
  const columns = pickColumns(withData.map(([, rows]) => rows), max);
  const seen = new Set();
  const rows = [];
  for (const [info, data] of withData) {
    if (seen.has(info.label)) continue; // e.g. revenue + revenues
    const values = columns.map((c) => {
      let best = null;
      for (const r of data) if (Math.abs(r.t - c) <= 10 * DAY && (!best || r.t >= best.t)) best = r;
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
  const order = Object.keys(KNOWN);
  rows.sort((a, b) => (order.indexOf(a.key) + 1 || 999) - (order.indexOf(b.key) + 1 || 999));
  const groups = GROUPS.map(([key, title]) => ({ key, title, rows: rows.filter((r) => r.group === key) })).filter((g) => g.rows.length);
  return { columns, groups };
}

/** Ratios derived from whichever statement rows exist. Values align to columns. */
export function derivedRatios(statements) {
  const find = (...keys) => statements.groups.flatMap((g) => g.rows).find((r) => keys.includes(r.key));
  const ni = find('netIncome');
  const rev = find('revenue', 'revenues');
  const assets = find('assets');
  const liab = find('liabilities');
  const equity = find('equity', 'stockholdersEquity');
  const shares = find('sharesOutstanding');
  const op = find('operatingIncome');
  const gp = find('grossProfit');
  const div = (a, b, scale = 1) => (a && b ? a.values.map((v, i) => (v !== null && b.values[i] ? (v / b.values[i]) * scale : null)) : null);
  const out = [
    ['Gross margin', div(gp, rev, 100), 'percent'],
    ['Operating margin', div(op, rev, 100), 'percent'],
    ['Net margin', div(ni, rev, 100), 'percent'],
    ['Return on assets', div(ni, assets, 100), 'percent'],
    ['Return on equity', div(ni, equity, 100), 'percent'],
    ['Liabilities / assets', div(liab, assets, 100), 'percent'],
    ['Net income per share', div(ni, shares), 'perShare'],
  ];
  return out.filter(([, values]) => values && values.some((v) => v !== null && Number.isFinite(v))).map(([label, values, unit]) => ({ label, values, unit }));
}
