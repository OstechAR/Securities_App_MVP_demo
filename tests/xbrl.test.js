import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjustPerShare, adjustedShares, annualFlows, detectSplits, instantRows, quarterFlows, sharesForPeriod, splitMultiplier } from '../assets/js/xbrl.js';

// Shapes copied from real API responses (values simplified).
const netIncome = {
  annual: [
    { start: '2023-01-30', end: '2023-04-30', val: 10, form: '10-K', fp: 'FY', filed: '2024-02-21' }, // a quarter inside a 10-K
    { start: '2023-01-30', end: '2024-01-28', val: 100, form: '10-K', fp: 'FY', filed: '2024-02-21' },
    { start: '2023-01-30', end: '2024-01-28', val: 101, form: '10-K', fp: 'FY', filed: '2025-02-26' }, // restated later
    { start: '2024-01-29', end: '2025-01-26', val: 200, form: '10-K', fp: 'FY', filed: '2025-02-26' },
  ],
  quarterly: [
    { start: '2024-01-29', end: '2024-04-28', val: 40, form: '10-Q', fp: 'Q1', filed: '2024-05-29' },
    { start: '2024-04-29', end: '2024-07-28', val: 45, form: '10-Q', fp: 'Q2', filed: '2024-08-28' },
  ],
  instants: [],
};

test('annualFlows keeps only full fiscal years and the latest restatement', () => {
  assert.deepEqual(annualFlows(netIncome).map((r) => [r.end, r.val]), [['2024-01-28', 101], ['2025-01-26', 200]]);
});

test('quarterFlows derives quarters from year-to-date totals and Q4 from the year', () => {
  const cashFlow = {
    annual: [{ start: '2024-01-29', end: '2025-01-26', val: 100, form: '10-K', filed: '2025-02-26' }],
    quarterly: [
      { start: '2024-01-29', end: '2024-04-28', val: 20, form: '10-Q', filed: '2024-05-29' },
      { start: '2024-01-29', end: '2024-07-28', val: 45, form: '10-Q', filed: '2024-08-28' }, // 6 months YTD
      { start: '2024-01-29', end: '2024-10-27', val: 70, form: '10-Q', filed: '2024-11-20' }, // 9 months YTD
    ],
  };
  assert.deepEqual(quarterFlows(cashFlow).map((r) => [r.end, r.val]), [['2024-04-28', 20], ['2024-07-28', 25], ['2024-10-27', 25], ['2025-01-26', 30]]);
  // reported quarters are used as-is
  assert.deepEqual(quarterFlows(netIncome).map((r) => r.val), [10, 40, 45]);
});

const shares = {
  instants: [
    { start: null, end: '2021-05-21', val: 620e6, filed: '2021-05-26' },
    { start: null, end: '2021-08-13', val: 2.5e9, filed: '2021-08-20' }, // 4-for-1
    { start: null, end: '2024-05-24', val: 2.46e9, filed: '2024-05-29' },
    { start: null, end: '2024-08-23', val: 24.53e9, filed: '2024-08-28' }, // 10-for-1
    { start: null, end: '2024-11-15', val: 24.49e9, filed: '2024-11-20' },
  ],
};

test('splits are detected from clean share-count jumps and history is restated', () => {
  const splits = detectSplits(shares);
  assert.deepEqual(splits.map((s) => s.factor), [4, 10]);
  assert.equal(splitMultiplier(splits, Date.parse('2021-01-01')), 40);
  assert.equal(splitMultiplier(splits, Date.parse('2023-01-01')), 10);
  assert.equal(splitMultiplier(splits, Date.parse('2025-01-01')), 1);
  const adj = adjustedShares(shares);
  assert.equal(adj[0].value, 620e6 * 40);
  assert.equal(adj[2].value, 2.46e9 * 10);
  assert.equal(adj[4].value, 24.49e9);
  // ordinary buybacks/issuance are not treated as splits
  assert.deepEqual(detectSplits({ instants: [{ end: '2024-01-01', val: 100 }, { end: '2024-04-01', val: 112 }, { end: '2024-07-01', val: 97 }] }), []);
});

test('per-share figures before a split are restated', () => {
  const splits = detectSplits(shares);
  const rows = [
    { end: '2024-04-28', t: Date.parse('2024-04-28'), val: 0.04, filed: Date.parse('2024-05-29') }, // filed before the 10-for-1
    { end: '2024-07-28', t: Date.parse('2024-07-28'), val: 0.01, filed: Date.parse('2024-08-28') }, // filed after it
    { end: '2024-01-28', t: Date.parse('2024-01-28'), val: 1.19, filed: Date.parse('2025-02-26') }, // old period restated after the split
    { end: '2023-04-30', t: Date.parse('2023-04-30'), val: 0.82, filed: 0 }, // no filing date: fall back to the period end
  ];
  const out = adjustPerShare(rows, splits);
  assert.equal(out[0].val.toFixed(4), '0.0040');
  assert.equal(out[1].val, 0.01);
  assert.equal(out[2].val, 1.19);
  assert.equal(out[3].val.toFixed(3), '0.082');
});

test('cover-page share counts attach to the period they follow', () => {
  const rows = adjustedShares(shares);
  assert.equal(sharesForPeriod(rows, Date.parse('2024-07-28')).date, '2024-08-23');
  assert.equal(sharesForPeriod(rows, Date.parse('2023-01-29')).date, '2021-08-13'); // nothing after: latest before
  assert.equal(instantRows(shares).length, 5);
});
