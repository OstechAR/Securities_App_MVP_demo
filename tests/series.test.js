import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCompareSeries, buildPESeries, compareTrend, dividendRows, indexRows, instantSeries, latestAtOrBefore, nearestByTime, niceTicks, normalizeHistory, summarizeHistory } from '../assets/js/series.js';

const hist = (pairs) => pairs.map(([date, close]) => ({ date, close }));

test('normalizeHistory sorts, drops invalid rows and prefers datetime', () => {
  const rows = normalizeHistory([
    { date: '2024-01-03', close: 3 },
    { date: '2024-01-01', close: 1 },
    { date: 'bad', close: 2 },
    { datetime: '2024-01-02 10:00:00', date: 'x', close: '2' },
    { date: '2024-01-04', close: null },
  ]);
  assert.deepEqual(rows.map((r) => r.close), [1, 2, 3]);
  assert.equal(rows[1].date, '2024-01-02 10:00:00');
});

test('instantSeries de-duplicates by period end', () => {
  const s = instantSeries({ quarterly: [{ end: '2024-03-31', val: 1 }], annual: [{ end: '2024-03-31', val: 2 }, { end: '2023-12-31', val: 5 }] });
  assert.deepEqual(s.map((r) => [r.date, r.value]), [['2023-12-31', 5], ['2024-03-31', 2]]);
});

test('latestAtOrBefore never returns a future observation', () => {
  const s = instantSeries({ instants: [{ end: '2024-06-30', val: 10 }] });
  assert.equal(latestAtOrBefore(s, '2024-01-01'), null);
  assert.equal(latestAtOrBefore(s, '2024-07-01').value, 10);
});

test('nearestByTime respects tolerance', () => {
  const rows = normalizeHistory(hist([['2024-01-01', 1], ['2024-02-01', 2]]));
  assert.equal(nearestByTime(rows, '2024-01-04').close, 1);
  assert.equal(nearestByTime(rows, '2024-01-20').close, 2);
  assert.equal(nearestByTime(rows, '2020-01-01', 10 * 86_400_000), null);
});

test('summarizeHistory reports change, high and low', () => {
  const s = summarizeHistory(normalizeHistory(hist([['2024-01-01', 10], ['2024-01-02', 15], ['2024-01-03', 8], ['2024-01-04', 12]])));
  assert.equal(s.high.close, 15);
  assert.equal(s.low.close, 8);
  assert.equal(s.changePct.toFixed(2), '20.00');
});

const financials = {
  sharesOutstanding: { instants: [{ end: '2023-03-31', val: 100 }, { end: '2023-06-30', val: 110 }] },
  assets: { instants: [{ end: '2023-03-31', val: 5000 }, { end: '2023-06-30', val: 6000 }, { end: '2015-12-31', val: 1 }] },
  netIncome: { annual: [{ end: '2023-06-30', val: 500 }, { end: '2023-06-30', val: 550 }, { end: '2010-06-30', val: 10 }, { end: '2022-06-30', val: -5 }] },
};

test('buildCompareSeries aligns reporting periods for long ranges', () => {
  const history = hist([['2023-01-03', 40], ['2023-03-30', 50], ['2023-06-29', 60], ['2023-12-29', 70]]);
  const { rows, short } = buildCompareSeries(history, financials, {}, '1Y');
  assert.equal(short, false);
  assert.deepEqual(rows.map((r) => [r.date, r.marketCap, r.assets]), [['2023-03-31', 5000, 5000], ['2023-06-30', 6600, 6000]]);
  const trend = compareTrend(rows);
  assert.equal(trend.marketCapChange.toFixed(1), '32.0');
  assert.equal(trend.assetChange.toFixed(1), '20.0');
});

test('buildCompareSeries holds assets constant for short ranges', () => {
  const history = hist([['2023-07-03', 10], ['2023-07-05', 12]]);
  const { rows, short } = buildCompareSeries(history, financials, {}, '1W');
  assert.equal(short, true);
  assert.deepEqual(rows.map((r) => [r.marketCap, r.assets]), [[1100, 6000], [1320, 6000]]);
});

test('buildCompareSeries reports missing fundamentals', () => {
  const r = buildCompareSeries(hist([['2023-07-03', 10]]), {}, {}, '1D');
  assert.equal(r.reason, 'no-fundamentals');
});

test('indexRows rebases to 100', () => {
  const out = indexRows([{ a: 50 }, { a: 75 }], ['a']);
  assert.deepEqual(out.map((r) => r.a), [100, 150]);
});

test('buildPESeries skips losses, dedupes restatements and ignores far-away prices', () => {
  const history = hist([['2023-06-30', 30]]);
  const pe = buildPESeries(history, financials);
  assert.equal(pe.length, 1); // 2010 has no price within tolerance; 2022 is a loss
  assert.equal(pe[0].pe.toFixed(2), ((30 * 110) / 550).toFixed(2));
});

test('dividendRows prefers quarterly data and sorts ascending', () => {
  const d = dividendRows({ quarterly: [{ end: '2024-06-30', val: 0.2, fp: 'Q2' }, { end: '2024-03-31', val: 0.1, fp: 'Q1' }], annual: [{ end: '2023-12-31', val: 1 }] });
  assert.equal(d.frequency, 'quarterly');
  assert.deepEqual(d.rows.map((r) => r.val), [0.1, 0.2]);
});

test('niceTicks produces round, ascending steps', () => {
  assert.deepEqual(niceTicks(0, 100, 5), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(niceTicks(0.12, 0.88, 4), [0.2, 0.4, 0.6, 0.8]);
  const t = niceTicks(5, 5, 4);
  assert.ok(t.length >= 2 && t.every((v, i) => i === 0 || v > t[i - 1]));
});
