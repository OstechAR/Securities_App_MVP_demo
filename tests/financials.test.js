import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStatements, derivedRatios, metricInfo } from '../assets/js/financials.js';

// Shapes follow real API responses: flows have start/end, balances have start: null,
// "annual" also contains quarters, and cover-page share counts are dated after period end.
const flow = (start, end, val, form = '10-K', filed = end) => ({ start, end, val, form, filed });
const bal = (end, val, form = '10-K') => ({ start: null, end, val, form, filed: end });
const financials = {
  revenue: { annual: [flow('2022-01-01', '2022-12-31', 100), flow('2023-01-01', '2023-12-31', 120), flow('2023-10-01', '2023-12-31', 33)], quarterly: [flow('2024-01-01', '2024-03-31', 35, '10-Q')] },
  revenues: { annual: [flow('2023-01-01', '2023-12-31', 999)] }, // duplicate label is skipped
  netIncome: { annual: [flow('2022-01-01', '2022-12-31', -10), flow('2023-01-01', '2023-12-31', -5)] },
  assets: { instants: [bal('2022-12-31', 400), bal('2023-06-30', 450, '10-Q'), bal('2023-12-31', 500)] },
  sharesOutstanding: { instants: [bal('2023-02-15', 10), bal('2023-05-15', 10), bal('2023-08-15', 20), bal('2024-02-14', 20)] }, // 2-for-1 split mid-2023
  dilutedEps: { annual: [flow('2022-01-01', '2022-12-31', -1.0, '10-K', '2023-02-20'), flow('2023-01-01', '2023-12-31', -0.25, '10-K', '2024-02-20')] },
  customThing: { annual: [flow('2023-01-01', '2023-12-31', 7)] },
  empty: {},
  broken: null,
};

test('annual statements use full fiscal years, align balances and skip duplicates', () => {
  const s = buildStatements(financials, { period: 'annual' });
  assert.equal(s.columns.length, 2);
  const rows = s.groups.flatMap((g) => g.rows);
  const rev = rows.find((r) => r.label === 'Revenue');
  assert.deepEqual(rev.values, [100, 120]); // the 3-month figure in "annual" is ignored
  assert.equal(rev.change.toFixed(1), '20.0');
  assert.equal(rows.find((r) => r.key === 'netIncome').change.toFixed(1), '50.0'); // smaller loss = improvement
  assert.deepEqual(rows.find((r) => r.key === 'assets').values, [400, 500]);
  assert.equal(rows.filter((r) => r.label === 'Revenue').length, 1);
  assert.equal(s.groups.at(-1).rows[0].label, 'Custom Thing');
});

test('share counts and per-share figures are restated for splits', () => {
  const s = buildStatements(financials, { period: 'annual' });
  const rows = s.groups.flatMap((g) => g.rows);
  assert.deepEqual(rows.find((r) => r.key === 'sharesOutstanding').values, [20, 20]); // cover date after year end, pre-split count doubled
  assert.deepEqual(rows.find((r) => r.key === 'dilutedEps').values, [-0.5, -0.25]); // pre-split EPS halved
  assert.equal(s.splitAdjusted, true);
});

test('quarterly statements use discrete quarters', () => {
  const s = buildStatements(financials, { period: 'quarterly' });
  const rev = s.groups.flatMap((g) => g.rows).find((r) => r.label === 'Revenue');
  assert.deepEqual(rev.values, [33, 35]);
});

test('derived ratios use available rows only', () => {
  const ratios = derivedRatios(buildStatements(financials, { period: 'annual' }));
  const labels = ratios.map((r) => r.label);
  assert.ok(labels.includes('Net margin'));
  assert.ok(labels.includes('Return on assets'));
  assert.ok(!labels.includes('Gross margin'));
  assert.equal(ratios.find((r) => r.label === 'Net margin').values[1].toFixed(2), ((-5 / 120) * 100).toFixed(2));
});

test('metricInfo infers units and empty input is handled', () => {
  assert.equal(metricInfo('bookValuePerShare').unit, 'perShare');
  assert.equal(metricInfo('weightedShares').unit, 'shares');
  assert.equal(metricInfo('dilutedEps').label, 'EPS (diluted)');
  assert.deepEqual(buildStatements(undefined), { columns: [], groups: [], splitAdjusted: false });
});
