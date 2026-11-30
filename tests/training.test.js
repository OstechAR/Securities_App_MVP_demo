import { test } from 'node:test';
import assert from 'node:assert/strict';
import { START_CASH, benchmarkSeries, createPortfolio, createState, ensureSeason, executeTrade, formatCountdown, portfolioSeries, roundShares, sanitizeState, seasonInfo, valuePortfolio } from '../assets/js/training.js';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 5); // season epoch (a Monday)

test('seasons are 14-day windows starting Monday 00:00 UTC', () => {
  assert.equal(new Date(T0).getUTCDay(), 1);
  const s = seasonInfo(T0 + 3 * DAY);
  assert.equal(s.index, 0);
  assert.equal(s.start, T0);
  assert.equal(s.end, T0 + 14 * DAY);
  assert.equal(s.msLeft, 11 * DAY);
  assert.equal(seasonInfo(T0 + 14 * DAY).index, 1);
  assert.equal(seasonInfo(T0 - 1).index, -1);
  assert.equal(formatCountdown(2 * DAY + 3 * 3_600_000), '2d 3h');
  assert.equal(formatCountdown(3 * 3_600_000 + 5 * 60_000), '3h 5m');
  assert.equal(formatCountdown(20_000), '1m');
});

test('buying and selling updates cash, cost basis and the log without mutating', () => {
  const p = createPortfolio('A', 'a');
  const buy = executeTrade(p, { symbol: 'KO', side: 'buy', shares: 100, price: 50, time: 1 });
  assert.equal(buy.ok, true);
  assert.equal(p.cash, START_CASH); // original untouched
  assert.equal(buy.portfolio.cash, START_CASH - 5000);
  assert.deepEqual(buy.portfolio.positions.KO, { name: 'KO', shares: 100, cost: 5000, lastPrice: 50 });

  const more = executeTrade(buy.portfolio, { symbol: 'KO', side: 'buy', shares: 100, price: 60, time: 2 }).portfolio;
  assert.equal(more.positions.KO.cost, 11000);
  const sell = executeTrade(more, { symbol: 'KO', side: 'sell', shares: 50, price: 70, time: 3 }).portfolio;
  assert.equal(sell.positions.KO.shares, 150);
  assert.equal(sell.positions.KO.cost, 8250); // average cost preserved
  assert.equal(sell.cash, START_CASH - 11000 + 3500);
  assert.equal(sell.trades.length, 3);
  assert.equal(sell.trades[0].side, 'sell'); // newest first

  const all = executeTrade(sell, { symbol: 'KO', side: 'sell', shares: 150, price: 70 }).portfolio;
  assert.equal(all.positions.KO, undefined);
});

test('invalid orders are rejected with a reason', () => {
  const p = createPortfolio('A', 'a');
  assert.match(executeTrade(p, { symbol: 'KO', side: 'buy', shares: 1e6, price: 50 }).error, /Not enough cash/);
  assert.match(executeTrade(p, { symbol: 'KO', side: 'sell', shares: 1, price: 50 }).error, /at most 0 shares/);
  assert.match(executeTrade(p, { symbol: 'KO', side: 'buy', shares: 0, price: 50 }).error, /greater than zero/);
  assert.match(executeTrade(p, { symbol: 'KO', side: 'buy', shares: 1, price: NaN }).error, /No market price/);
  assert.match(executeTrade(p, { symbol: '', side: 'buy', shares: 1, price: 5 }).error, /Choose a company/);
  // spending all cash with fractional shares never overdraws
  const max = executeTrade(p, { symbol: 'X', side: 'buy', shares: roundShares(START_CASH / 33.33), price: 33.33 });
  assert.equal(max.ok, true);
  assert.ok(max.portfolio.cash >= 0);
});

test('valuation uses live prices, then saved prices, then cost', () => {
  let p = createPortfolio('A', 'a');
  p = executeTrade(p, { symbol: 'KO', side: 'buy', shares: 100, price: 50 }).portfolio;
  p = executeTrade(p, { symbol: 'XOM', side: 'buy', shares: 10, price: 100 }).portfolio;
  const v = valuePortfolio(p, { KO: 55 });
  assert.equal(v.total, START_CASH + 500);
  assert.equal(v.pl, 500);
  assert.equal(v.positions[0].symbol, 'KO');
  assert.equal(v.positions[0].plPct.toFixed(1), '10.0');
  assert.equal(v.positions[1].live, false);
  assert.equal(Math.round(v.positions.reduce((s, x) => s + x.weight, 0) + (v.cash / v.total) * 100), 100);
});

test('a finished season is archived and every portfolio resets', () => {
  let state = createState(T0 + DAY);
  const traded = executeTrade(state.portfolios[0], { symbol: 'KO', side: 'buy', shares: 100, price: 50 }).portfolio;
  traded.positions.KO.lastPrice = 60;
  state = { ...state, portfolios: [traded, createPortfolio('Idle', 'idle')] };

  assert.equal(ensureSeason(state, T0 + 13 * DAY).rolled, false);
  const { state: next, rolled } = ensureSeason(state, T0 + 15 * DAY);
  assert.equal(rolled, true);
  assert.equal(next.season, 1);
  assert.equal(next.portfolios.length, 2);
  assert.ok(next.portfolios.every((p) => p.cash === START_CASH && !p.trades.length && !Object.keys(p.positions).length));
  assert.deepEqual(next.archive, [{ season: 1, name: 'Portfolio 1', finalValue: START_CASH + 1000, returnPct: 1, trades: 1 }]);
  assert.equal(next.portfolios[0].id, state.portfolios[0].id);
});

test('sanitizeState recovers from corrupt storage', () => {
  assert.equal(sanitizeState(null, T0).portfolios.length, 1);
  assert.equal(sanitizeState({ season: 'x', portfolios: [] }, T0).season, 0);
  const ok = sanitizeState({ season: 3, activeId: 'gone', portfolios: [{ id: 'a', name: 'A', cash: 5, positions: { KO: { shares: 0, cost: 0 }, X: { shares: 2, cost: 10 } }, trades: [null, { symbol: 'X', shares: 2, price: 5 }] }] }, T0);
  assert.equal(ok.activeId, 'a');
  assert.deepEqual(Object.keys(ok.portfolios[0].positions), ['X']);
  assert.equal(ok.portfolios[0].trades.length, 1);
});

test('portfolioSeries replays trades against daily closes', () => {
  const season = seasonInfo(T0 + DAY);
  let p = createPortfolio('A', 'a');
  // Buy 100 @ 50 on day 1 at 15:00, sell 40 @ 60 on day 3 at 15:00.
  p = executeTrade(p, { symbol: 'KO', side: 'buy', shares: 100, price: 50, time: T0 + DAY + 15 * 3_600_000 }).portfolio;
  p = executeTrade(p, { symbol: 'KO', side: 'sell', shares: 40, price: 60, time: T0 + 3 * DAY + 15 * 3_600_000 }).portfolio;
  const day = (n) => new Date(T0 + n * DAY).toISOString().slice(0, 10);
  const histories = { KO: [0, 1, 2, 3, 4].map((n) => ({ t: T0 + n * DAY, date: day(n), close: [48, 52, 55, 61, 58][n] })) };
  const now = T0 + 5 * DAY;
  const series = portfolioSeries(p, histories, season, { now, latest: { KO: 59 } });
  const at = (t) => series.find((r) => r.t === t)?.value;
  assert.equal(series[0].value, START_CASH); // season start
  assert.equal(at(T0 + 21 * 3_600_000), START_CASH); // day-0 close, before any trade
  assert.equal(at(T0 + DAY + 15 * 3_600_000), START_CASH); // fill: cash ↔ shares at the same price
  assert.equal(at(T0 + DAY + 21 * 3_600_000), START_CASH + 100 * 2); // day-1 close 52
  assert.equal(at(T0 + 2 * DAY + 21 * 3_600_000), START_CASH + 100 * 5);
  assert.equal(at(T0 + 3 * DAY + 15 * 3_600_000), START_CASH + 100 * 10); // sold 40 @ 60
  assert.equal(at(T0 + 3 * DAY + 21 * 3_600_000), START_CASH + 400 + 60 * 11); // 60 left @ 61
  assert.equal(series.at(-1).value, START_CASH + 400 + 60 * 9); // latest quote 59
  assert.ok(series.every((r, i) => i === 0 || r.t > series[i - 1].t));
});

test('benchmarkSeries rebases to the starting cash', () => {
  const season = seasonInfo(T0 + DAY);
  const hist = [-1, 0, 1].map((n) => ({ t: T0 + n * DAY, date: new Date(T0 + n * DAY).toISOString().slice(0, 10), close: [400, 410, 420][n + 1] }));
  const out = benchmarkSeries(hist, [season.start, T0 + 21 * 3_600_000, T0 + DAY + 21 * 3_600_000], season);
  assert.deepEqual(out, [START_CASH, 102500, 105000]);
  assert.equal(benchmarkSeries([], [1], season), null);
});
