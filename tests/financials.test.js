import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStatements, derivedRatios, metricInfo } from '../assets/js/financials.js';

const financials = {
  revenue: { annual: [{ end: '2022-12-31', val: 100 }, { end: '2023-12-31', val: 120 }] },
  revenues: { annual: [{ end: '2023-12-31', val: 999 }] }, // duplicate label is skipped
  netIncome: { annual: [{ end: '2022-12-31', val: -10 }, { end: '2023-12-31', val: -5 }] },
  assets: { instants: [{ end: '2022-12-31', val: 400, form: '10-K' }, { end: '2023-06-30', val: 450, form: '10-Q' }, { end: '2024-01-02', val: 500, form: '10-K' }] },
  sharesOutstanding: { instants: [{ end: '2023-12-31', val: 10, fp: 'FY' }] },
  customThing: { annual: [{ end: '2023-12-31', val: 7 }] },
  empty: {},
};

test('statements align periods, group rows and skip duplicates', () => {
  const s = buildStatements(financials, { period: 'annual' });
  assert.equal(s.columns.length, 2);
  const rows = s.groups.flatMap((g) => g.rows);
  const rev = rows.find((r) => r.label === 'Revenue');
  assert.deepEqual(rev.values, [100, 120]);
  assert.equal(rev.change.toFixed(1), '20.0');
  // a smaller loss is an improvement
  assert.equal(rows.find((r) => r.key === 'netIncome').change.toFixed(1), '50.0');
  // assets matched within 10 days of the fiscal year end; mid-year 10-Q ignored for annual
  assert.deepEqual(rows.find((r) => r.key === 'assets').values, [400, 500]);
  assert.equal(rows.filter((r) => r.label === 'Revenue').length, 1);
  assert.equal(s.groups.at(-1).key, 'other');
  assert.equal(s.groups.at(-1).rows[0].label, 'Custom Thing');
});

test('derived ratios use available rows only', () => {
  const ratios = derivedRatios(buildStatements(financials, { period: 'annual' }));
  const labels = ratios.map((r) => r.label);
  assert.ok(labels.includes('Net margin'));
  assert.ok(labels.includes('Return on assets'));
  assert.ok(!labels.includes('Gross margin'));
  assert.equal(ratios.find((r) => r.label === 'Net margin').values[1].toFixed(2), (-5 / 120 * 100).toFixed(2));
});

test('metricInfo infers units for unknown keys', () => {
  assert.equal(metricInfo('bookValuePerShare').unit, 'perShare');
  assert.equal(metricInfo('weightedShares').unit, 'shares');
  assert.equal(metricInfo('netIncome').label, 'Net income');
});

test('empty input is handled', () => {
  assert.deepEqual(buildStatements(undefined), { columns: [], groups: [] });
});
