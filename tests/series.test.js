import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCompareSeries, buildPESeries, compareTrend, dividendRows, indexRows, instantSeries, latestAtOrBefore, nearestByTime, niceTicks, normalizeHistory, prepareHistory, summarizeHistory } from '../assets/js/series.js';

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

const flow = (start, end, val) => ({ start, end, val, form: '10-K', filed: end });
const bal = (end, val) => ({ start: null, end, val, form: '10-Q', filed: end });
const financials = {
  sharesOutstanding: { instants: [bal('2023-04-20', 100), bal('2023-07-20', 110)] }, // cover-page dates
  assets: { instants: [bal('2023-03-31', 5000), bal('2023-06-30', 6000), bal('2015-12-31', 1)] },
  netIncome: {
    annual: [
      flow('2022-07-01', '2023-06-30', 500),
      { ...flow('2022-07-01', '2023-06-30', 550), filed: '2024-08-01' }, // restated
      flow('2023-04-01', '2023-06-30', 140), // a quarter reported in the 10-K
      flow('2009-07-01', '2010-06-30', 10), // no price that far back
      flow('2021-07-01', '2022-06-30', -5), // loss
    ],
  },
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

test('buildCompareSeries restates share counts for stock splits', () => {
  const split = { ...financials, sharesOutstanding: { instants: [bal('2023-04-20', 100), bal('2023-07-20', 1000)] } }; // 10-for-1
  const history = hist([['2023-03-30', 5], ['2023-06-29', 6]]); // split-adjusted prices
  const { rows } = buildCompareSeries(history, split, {}, '1Y');
  assert.deepEqual(rows.map((r) => r.marketCap), [5000, 6000]); // not 500 → 6000
});

test('buildCompareSeries holds assets constant for short ranges', () => {
  const history = hist([['2023-07-21', 10], ['2023-07-24', 12]]);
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

test('buildPESeries uses full fiscal years, the latest restatement and nearby prices only', () => {
  const pe = buildPESeries(hist([['2023-06-30', 30]]), financials);
  assert.equal(pe.length, 1); // the quarter, the loss and the unpriced year are all skipped
  assert.equal(pe[0].pe.toFixed(2), ((30 * 110) / 550).toFixed(2));
});

test('dividendRows uses discrete quarters and restates for splits', () => {
  const q = (start, end, val, filed) => ({ start, end, val, form: '10-Q', filed });
  const metric = {
    quarterly: [
      q('2024-01-01', '2024-03-31', 0.4, '2024-04-25'),
      q('2024-01-01', '2024-06-30', 0.8, '2024-07-25'), // year-to-date
      q('2024-07-01', '2024-09-30', 0.05, '2024-10-25'),
    ],
  };
  const shares = { instants: [bal('2024-04-20', 100), bal('2024-07-20', 100), bal('2024-10-20', 1000)] }; // 10-for-1 before Q3 report
  const d = dividendRows(metric, shares);
  assert.equal(d.frequency, 'quarterly');
  assert.deepEqual(d.rows.map((r) => [r.end, Number(r.val.toFixed(3))]), [['2024-03-31', 0.04], ['2024-06-30', 0.04], ['2024-09-30', 0.05]]);
  assert.equal(dividendRows({}, {}).rows.length, 0);
});

test('prepareHistory trims to the labelled range and re-dates period bars', () => {
  const now = Date.UTC(2026, 10, 30, 18);
  const intraday = { interval: '5min', history: [['2026-11-27 15:55:00', 1], ['2026-11-30 09:30:00', 2], ['2026-11-30 09:35:00', 3]].map(([datetime, close]) => ({ datetime, close })) };
  assert.deepEqual(prepareHistory(intraday, '1D', now).map((r) => r.close), [2, 3]); // latest session only
  const daily = { interval: '1day', history: [['2025-06-11', 1], ['2025-12-01', 2], ['2026-11-30', 3]].map(([date, close]) => ({ date, datetime: date, close })) };
  assert.deepEqual(prepareHistory(daily, '1Y', now).map((r) => r.close), [2, 3]); // 17 months trimmed to 12
  const monthly = { interval: '1month', history: [['2025-12-01', 10], ['2026-01-01', 11], ['2026-11-01', 12]].map(([date, close]) => ({ date, datetime: date, close })) };
  const m = prepareHistory(monthly, 'ALL', now);
  assert.deepEqual(m.map((r) => r.date), ['2025-12-31', '2026-01-31', '2026-11-30']); // month-end, current month capped at now
  // so a 31 December year-end matches December's close, not January's
  assert.equal(nearestByTime(m, '2025-12-31', 10 * 86_400_000).close, 10);
  const weekly = { interval: '1week', history: [{ date: '2026-11-16', close: 5 }, { date: '2026-11-23', close: 6 }] };
  assert.deepEqual(prepareHistory(weekly, '5Y', now).map((r) => r.date), ['2026-11-20', '2026-11-27']);
  assert.deepEqual(prepareHistory({}, '1D', now), []);
});

test('niceTicks produces round, ascending steps', () => {
  assert.deepEqual(niceTicks(0, 100, 5), [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(niceTicks(0.12, 0.88, 4), [0.2, 0.4, 0.6, 0.8]);
  const t = niceTicks(5, 5, 4);
  assert.ok(t.length >= 2 && t.every((v, i) => i === 0 || v > t[i - 1]));
});
