/**
 * Training zone: paper portfolios traded at real market prices.
 *
 * Pure state logic (no DOM, no network) so the rules are unit-tested:
 *  - Seasons are fixed 14-day windows starting Monday 00:00 UTC. Everyone is
 *    on the same calendar, and every portfolio resets when a season ends.
 *  - Each portfolio starts a season with $100,000 of virtual cash.
 *  - Trades fill at the latest available market price; fractional shares allowed.
 */
import { hasTime } from './format.js';

const DAY = 86_400_000;
export const SEASON_DAYS = 14;
export const START_CASH = 100_000;
export const MAX_PORTFOLIOS = 3;
export const MAX_ARCHIVE = 12;
const SEASON_EPOCH = Date.UTC(2026, 0, 5); // a Monday
const EPSILON = 1e-6;

const round = (n, dp) => Math.round(n * 10 ** dp) / 10 ** dp;
export const roundShares = (n) => Math.floor(n * 1e4 + 1e-6) / 1e4;

export function seasonInfo(now = Date.now()) {
  const span = SEASON_DAYS * DAY;
  const index = Math.floor((now - SEASON_EPOCH) / span);
  const start = SEASON_EPOCH + index * span;
  return { index, number: index + 1, start, end: start + span, msLeft: start + span - now };
}

export function formatCountdown(ms) {
  if (ms <= 0) return 'now';
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}

export function createPortfolio(name, id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`) {
  return { id, name, cash: START_CASH, positions: {}, trades: [] };
}

export function createState(now = Date.now()) {
  const first = createPortfolio('Portfolio 1');
  return { season: seasonInfo(now).index, activeId: first.id, portfolios: [first], archive: [] };
}

/** Defensive parse of whatever is in storage. */
export function sanitizeState(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.portfolios) || !raw.portfolios.length || !Number.isInteger(raw.season)) return createState(now);
  const portfolios = raw.portfolios
    .filter((p) => p && typeof p.id === 'string' && Number.isFinite(p.cash))
    .slice(0, MAX_PORTFOLIOS)
    .map((p) => ({
      id: p.id,
      name: String(p.name || 'Portfolio').slice(0, 40),
      cash: p.cash,
      positions: Object.fromEntries(Object.entries(p.positions && typeof p.positions === 'object' ? p.positions : {}).filter(([, v]) => v && v.shares > EPSILON && Number.isFinite(v.cost))),
      trades: Array.isArray(p.trades) ? p.trades.filter((t) => t && t.symbol && Number.isFinite(t.shares) && Number.isFinite(t.price)) : [],
    }));
  if (!portfolios.length) return createState(now);
  return {
    season: raw.season,
    activeId: portfolios.some((p) => p.id === raw.activeId) ? raw.activeId : portfolios[0].id,
    portfolios,
    archive: Array.isArray(raw.archive) ? raw.archive.filter((a) => a && Number.isFinite(a.finalValue)).slice(0, MAX_ARCHIVE) : [],
  };
}

export function valuePortfolio(portfolio, prices = {}) {
  let invested = 0;
  let costBasis = 0;
  const positions = Object.entries(portfolio.positions).map(([symbol, pos]) => {
    const price = Number.isFinite(prices[symbol]) ? prices[symbol] : Number.isFinite(pos.lastPrice) ? pos.lastPrice : pos.cost / pos.shares;
    const value = pos.shares * price;
    invested += value;
    costBasis += pos.cost;
    return { symbol, name: pos.name || symbol, shares: pos.shares, avgCost: pos.cost / pos.shares, cost: pos.cost, price, value, pl: value - pos.cost, plPct: pos.cost ? (value / pos.cost - 1) * 100 : null, live: Number.isFinite(prices[symbol]) };
  });
  const total = portfolio.cash + invested;
  for (const p of positions) p.weight = total ? (p.value / total) * 100 : 0;
  positions.sort((a, b) => b.value - a.value);
  return { positions, cash: portfolio.cash, invested, costBasis, total, pl: total - START_CASH, plPct: (total / START_CASH - 1) * 100 };
}

/**
 * If the stored season is over, archive each portfolio that traded and start
 * fresh. Final values use the last prices saved on each position.
 */
export function ensureSeason(state, now = Date.now()) {
  const current = seasonInfo(now).index;
  if (state.season === current) return { state, rolled: false };
  const ended = state.portfolios
    .filter((p) => p.trades.length)
    .map((p) => {
      const v = valuePortfolio(p);
      return { season: state.season + 1, name: p.name, finalValue: round(v.total, 2), returnPct: round(v.plPct, 2), trades: p.trades.length };
    });
  const portfolios = state.portfolios.map((p) => createPortfolio(p.name, p.id));
  return {
    rolled: true,
    state: { season: current, activeId: state.activeId, portfolios, archive: [...ended, ...state.archive].slice(0, MAX_ARCHIVE) },
  };
}

/** Returns { ok: true, portfolio, trade } or { ok: false, error }. Never mutates. */
export function executeTrade(portfolio, { symbol, name, side, shares, price, time = Date.now() }) {
  if (!symbol) return { ok: false, error: 'Choose a company to trade.' };
  if (!Number.isFinite(price) || price <= 0) return { ok: false, error: 'No market price is available for this symbol right now.' };
  const qty = roundShares(shares);
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: 'Enter a quantity greater than zero.' };
  const amount = round(qty * price, 2);
  const positions = { ...portfolio.positions };
  const held = positions[symbol];
  let cash = portfolio.cash;

  if (side === 'buy') {
    if (amount > cash + 0.005) return { ok: false, error: `Not enough cash. This order costs $${amount.toFixed(2)} and you have $${cash.toFixed(2)}.` };
    cash -= amount;
    positions[symbol] = { name: name || held?.name || symbol, shares: (held?.shares || 0) + qty, cost: (held?.cost || 0) + amount, lastPrice: price };
  } else if (side === 'sell') {
    if (!held || qty > held.shares + EPSILON) return { ok: false, error: `You can sell at most ${held ? roundShares(held.shares) : 0} shares of ${symbol}.` };
    const remaining = held.shares - qty;
    cash += amount;
    if (remaining <= 1e-4) delete positions[symbol];
    else positions[symbol] = { ...held, shares: remaining, cost: held.cost * (remaining / held.shares), lastPrice: price };
  } else {
    return { ok: false, error: 'Unknown order type.' };
  }
  const trade = { time, symbol, name: name || held?.name || symbol, side, shares: qty, price, amount };
  return { ok: true, trade, portfolio: { ...portfolio, cash: round(cash, 2), positions, trades: [trade, ...portfolio.trades] } };
}

/** Daily bars carry only a date; treat them as that day's close (21:00 UTC). */
function barTime(row) {
  return hasTime(row.date) ? row.t : row.t + 21 * 3_600_000;
}

/**
 * Portfolio value through the season: replay trades against price history.
 * `histories` is { SYMBOL: [{ t, date, close }] } (sorted). `latest` is
 * { SYMBOL: price } for the final "now" point.
 */
export function portfolioSeries(portfolio, histories, season, { now = Date.now(), latest = {} } = {}) {
  const trades = [...portfolio.trades].sort((a, b) => a.time - b.time);
  const symbols = [...new Set(trades.map((t) => t.symbol))];
  const bars = Object.fromEntries(symbols.map((s) => [s, (histories[s] || []).map((r) => ({ t: barTime(r), close: r.close }))]));
  const times = new Set([season.start]);
  for (const s of symbols) for (const b of bars[s]) if (b.t > season.start && b.t <= now) times.add(b.t);
  for (const t of trades) if (t.time >= season.start && t.time <= now) times.add(t.time);
  times.add(now);

  const cursor = Object.fromEntries(symbols.map((s) => [s, 0]));
  const lastPrice = {};
  const shares = {};
  let cash = START_CASH;
  let ti = 0;
  const out = [];
  for (const t of [...times].sort((a, b) => a - b)) {
    while (ti < trades.length && trades[ti].time <= t) {
      const tr = trades[ti];
      const sign = tr.side === 'buy' ? 1 : -1;
      shares[tr.symbol] = (shares[tr.symbol] || 0) + sign * tr.shares;
      cash -= sign * tr.amount;
      lastPrice[tr.symbol] = tr.price;
      ti += 1;
    }
    let value = cash;
    for (const s of symbols) {
      while (cursor[s] < bars[s].length && bars[s][cursor[s]].t <= t) {
        // A bar older than the latest fill must not override the fill price.
        const bar = bars[s][cursor[s]];
        const lastFill = trades.filter((x) => x.symbol === s && x.time <= t).at(-1);
        if (!lastFill || bar.t >= lastFill.time) lastPrice[s] = bar.close;
        cursor[s] += 1;
      }
      if (t === now && Number.isFinite(latest[s])) lastPrice[s] = latest[s];
      if (shares[s] > EPSILON) value += shares[s] * (lastPrice[s] ?? 0);
    }
    out.push({ t, date: new Date(t).toISOString(), value: round(value, 2) });
  }
  return out;
}

/** Benchmark rebased so it starts the season at START_CASH, sampled at `times`. */
export function benchmarkSeries(history, times, season) {
  const bars = (history || []).map((r) => ({ t: barTime(r), close: r.close }));
  if (!bars.length) return null;
  const at = (t) => {
    let v = null;
    for (const b of bars) {
      if (b.t <= t) v = b.close;
      else break;
    }
    return v;
  };
  const base = at(season.start) ?? bars.find((b) => b.t >= season.start)?.close;
  if (!base) return null;
  return times.map((t) => {
    const v = at(t);
    return v === null ? START_CASH : round((v / base) * START_CASH, 2);
  });
}
