/**
 * Training zone controller: persistence, quotes, order handling and the
 * season chart. The rules themselves live in training.js (pure, tested).
 */
import { createLineChart } from './components/chart.js';
import { showToast } from './components/toast.js';
import { byId, html, setHtml } from './dom.js';
import { currency, formatAxisDate, formatDate } from './format.js';
import { normalizeSymbol } from './router.js';
import { readJSON, writeJSON } from './storage.js';
import { MAX_PORTFOLIOS, START_CASH, benchmarkSeries, createPortfolio, ensureSeason, executeTrade, portfolioSeries, roundShares, sanitizeState, seasonInfo, formatCountdown, valuePortfolio } from './training.js';
import { activePortfolio, ticketEstimate } from './views/training.js';
import { errorBlock, loadingBlock } from './views/common.js';

const QUOTE_TTL_MS = 60_000;
const BENCHMARK = 'SPY';
const COLORS = { value: '#e3c58e', benchmark: '#8fb0d4' };

export function createTrainingController({ state, getHistory, getCompany, render, registerChart, isCurrent }) {
  const quotes = new Map(); // symbol -> { price, asOf, at }
  const emptyTicket = () => ({ symbol: '', name: '', side: 'buy', mode: 'shares', qty: '', price: null, asOf: null, status: 'idle', error: null });

  state.training = { data: null, ticket: emptyTicket(), prices: {}, benchmarkPct: null, renaming: false, confirm: null };
  const t = state.training;
  const onScreen = () => state.route.view === 'training';
  const rerender = () => onScreen() && render();

  function persist() {
    writeJSON('training', t.data);
  }

  /** Load from storage and apply the two-week reset if a season has ended. */
  function sync({ announce = true } = {}) {
    const stored = t.data || sanitizeState(readJSON('training', null));
    const { state: next, rolled } = ensureSeason(stored);
    t.data = next;
    if (rolled) {
      t.prices = {};
      t.benchmarkPct = null;
      t.ticket = emptyTicket();
      if (announce) showToast(`Season ${next.season + 1} has started. Portfolios were reset to ${currency(START_CASH, 0)}.`, { timeout: 6000 });
    }
    persist();
    return rolled;
  }

  const active = () => activePortfolio(t);
  function replaceActive(portfolio) {
    t.data = { ...t.data, portfolios: t.data.portfolios.map((p) => (p.id === portfolio.id ? portfolio : p)) };
    persist();
  }

  /** Latest tradable price: last intraday bar, else last recent close, else the quote. */
  async function fetchQuote(symbol, { force = false } = {}) {
    const cached = quotes.get(symbol);
    if (!force && cached && Date.now() - cached.at < QUOTE_TTL_MS) return cached;
    let quote = null;
    // The latest daily bar carries the current price, and the season chart needs
    // the same daily history, so one request serves both.
    for (const range of ['1M', '1D']) {
      try {
        const rows = await getHistory(symbol, range, { fresh: force && range === '1M' });
        if (rows.length) {
          const last = rows[rows.length - 1];
          quote = { price: last.close, asOf: last.date };
          break;
        }
      } catch {
        /* try the next source */
      }
    }
    if (!quote) {
      const data = await getCompany(symbol);
      const close = Number(data?.market?.quote?.close);
      if (!(close > 0)) throw new Error(`No market price is available for ${symbol}.`);
      quote = { price: close, asOf: data.market.quote.datetime || null };
    }
    const entry = { ...quote, at: Date.now() };
    quotes.set(symbol, entry);
    return entry;
  }

  async function refreshPrices({ force = false, announce = false } = {}) {
    const symbols = Object.keys(active().positions);
    if (!symbols.length) return;
    const results = await Promise.allSettled(symbols.map((s) => fetchQuote(s, { force })));
    let portfolio = active();
    let failed = 0;
    results.forEach((r, i) => {
      const s = symbols[i];
      if (r.status !== 'fulfilled' || !portfolio.positions[s]) {
        failed += 1;
        return;
      }
      t.prices[s] = r.value.price;
      // Saved so the season can be closed out even if the API is unreachable at reset time.
      portfolio = { ...portfolio, positions: { ...portfolio.positions, [s]: { ...portfolio.positions[s], lastPrice: r.value.price } } };
    });
    replaceActive(portfolio);
    if (announce) showToast(failed ? `Updated prices; ${failed} could not be refreshed.` : 'Prices updated.', { tone: failed ? 'error' : 'info' });
    rerender();
  }

  async function setTicketSymbol(rawSymbol, name, { side } = {}) {
    const symbol = normalizeSymbol(rawSymbol);
    if (!symbol) return;
    t.ticket = { ...t.ticket, symbol, name: name || symbol, status: 'loading', price: null, error: null, side: side || t.ticket.side };
    if (t.ticket.side === 'sell' && !active().positions[symbol]) t.ticket.side = 'buy';
    rerender();
    try {
      const q = await fetchQuote(symbol);
      if (t.ticket.symbol !== symbol) return;
      t.ticket = { ...t.ticket, status: 'ready', price: q.price, asOf: q.asOf };
    } catch (error) {
      if (t.ticket.symbol !== symbol) return;
      t.ticket = { ...t.ticket, status: 'error', error: error.message || 'Could not get a price.' };
    }
    rerender();
  }

  function parseQty(text) {
    const n = Number(String(text).replace(/[,$\s]/g, ''));
    return Number.isFinite(n) ? n : NaN;
  }

  function submitTrade() {
    sync();
    const k = t.ticket;
    if (!k.symbol) return showToast('Search for a company first.', { tone: 'error' });
    if (k.status !== 'ready') return showToast('Wait for the latest price before placing the order.', { tone: 'error' });
    const qty = parseQty(k.qty);
    const shares = k.mode === 'dollars' ? roundShares(qty / k.price) : qty;
    const result = executeTrade(active(), { symbol: k.symbol, name: k.name, side: k.side, shares, price: k.price });
    if (!result.ok) {
      showToast(result.error, { tone: 'error', timeout: 5000 });
      byId('ticketQty')?.focus();
      return;
    }
    replaceActive(result.portfolio);
    t.prices[k.symbol] = k.price;
    const { trade } = result;
    showToast(`${trade.side === 'buy' ? 'Bought' : 'Sold'} ${trade.shares} ${trade.symbol} at ${currency(trade.price)} (${currency(trade.amount)}).`);
    t.ticket = { ...k, qty: '', side: result.portfolio.positions[k.symbol] ? k.side : 'buy' };
    rerender();
  }

  function patchEstimate() {
    setHtml(byId('ticketEstimate'), ticketEstimate(t));
  }

  const confirmable = (kind, run) => {
    if (t.confirm !== kind) {
      t.confirm = kind;
      setTimeout(() => {
        if (t.confirm === kind) {
          t.confirm = null;
          rerender();
        }
      }, 4000);
      return rerender();
    }
    t.confirm = null;
    run();
    rerender();
  };

  const actions = {
    'training-select': (el) => {
      if (!t.data.portfolios.some((p) => p.id === el.dataset.id)) return;
      t.data = { ...t.data, activeId: el.dataset.id };
      t.prices = {};
      t.benchmarkPct = null;
      t.renaming = false;
      t.confirm = null;
      if (t.ticket.side === 'sell') t.ticket.side = 'buy';
      persist();
      rerender();
      refreshPrices();
    },
    'training-new': () => {
      if (t.data.portfolios.length >= MAX_PORTFOLIOS) return;
      const p = createPortfolio(`Portfolio ${t.data.portfolios.length + 1}`);
      t.data = { ...t.data, portfolios: [...t.data.portfolios, p], activeId: p.id };
      t.prices = {};
      t.benchmarkPct = null;
      t.renaming = true;
      persist();
      rerender();
    },
    'training-rename': () => {
      t.renaming = !t.renaming;
      rerender();
    },
    'training-delete': () =>
      confirmable('delete', () => {
        const gone = active();
        const portfolios = t.data.portfolios.filter((p) => p.id !== gone.id);
        t.data = { ...t.data, portfolios, activeId: portfolios[0].id };
        t.prices = {};
        persist();
        showToast(`Deleted “${gone.name}”.`);
        refreshPrices();
      }),
    'training-reset': () =>
      confirmable('reset', () => {
        const p = active();
        replaceActive(createPortfolio(p.name, p.id));
        t.prices = {};
        t.benchmarkPct = null;
        showToast(`“${p.name}” reset to ${currency(START_CASH, 0)}.`);
      }),
    'training-side': (el) => {
      t.ticket = { ...t.ticket, side: el.dataset.side === 'sell' ? 'sell' : 'buy', qty: '' };
      rerender();
    },
    'training-mode': (el) => {
      t.ticket = { ...t.ticket, mode: el.dataset.mode === 'dollars' ? 'dollars' : 'shares', qty: '' };
      rerender();
    },
    'training-quick': (el) => {
      const k = t.ticket;
      if (k.status !== 'ready') return;
      const pct = Number(el.dataset.pct) / 100;
      const p = active();
      if (k.side === 'buy') {
        const dollars = Math.floor(p.cash * pct * 100) / 100;
        k.qty = k.mode === 'dollars' ? String(dollars) : String(roundShares(dollars / k.price));
      } else {
        const sh = (p.positions[k.symbol]?.shares || 0) * pct;
        k.qty = k.mode === 'dollars' ? String(Math.floor(sh * k.price * 100) / 100) : String(roundShares(sh));
      }
      const input = byId('ticketQty');
      if (input) input.value = k.qty;
      patchEstimate();
    },
    'training-prefill': (el) => {
      setTicketSymbol(el.dataset.symbol, el.dataset.name, { side: el.dataset.side });
      t.ticket.qty = '';
      requestAnimationFrame(() => {
        byId('ticketTitle')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        byId('ticketQty')?.focus({ preventScroll: true });
      });
    },
    'training-refresh': () => refreshPrices({ force: true, announce: true }),
    'training-refresh-quote': () => t.ticket.symbol && setTicketSymbol(t.ticket.symbol, t.ticket.name),
  };

  async function mountChart(token) {
    const el = byId('trainingChart');
    if (!el) return;
    const portfolio = active();
    const season = seasonInfo();
    if (!portfolio.trades.length) {
      setHtml(el, html`<div class="state-block">Your portfolio value will be charted here after your first trade.</div>`);
      return;
    }
    setHtml(el, loadingBlock('Building season performance…'));
    const symbols = [...new Set(portfolio.trades.map((x) => x.symbol))];
    const settled = await Promise.allSettled([...symbols, BENCHMARK].map((s) => getHistory(s, '1M')));
    if (!isCurrent(token)) return;
    const histories = {};
    symbols.forEach((s, i) => {
      if (settled[i].status === 'fulfilled') histories[s] = settled[i].value;
    });
    const benchHistory = settled[symbols.length].status === 'fulfilled' ? settled[symbols.length].value : null;
    const series = portfolioSeries(portfolio, histories, season, { latest: t.prices });
    if (series.length < 2) {
      setHtml(el, errorBlock('Not enough price history to chart this season yet.'));
      return;
    }
    const bench = benchHistory ? benchmarkSeries(benchHistory, series.map((r) => r.t), season) : null;
    const rows = series.map((r, i) => ({ ...r, benchmark: bench ? bench[i] : null }));
    const benchPct = bench ? (bench[bench.length - 1] / START_CASH - 1) * 100 : null;
    if (benchPct !== t.benchmarkPct) {
      t.benchmarkPct = benchPct;
      // Update the comparison tile without a full re-render (which would restart this mount).
      const v = valuePortfolio(portfolio, t.prices);
      const tile = document.querySelector('.training-summary .metric:last-child');
      if (tile && Number.isFinite(benchPct)) {
        const raw = v.plPct - benchPct;
        const diff = Math.abs(raw) < 0.005 ? 0 : raw;
        setHtml(tile, html`<div class="metric-label">vs S&P 500 (SPY)</div><div class="metric-value tone-${diff > 0.005 ? 'up' : diff < -0.005 ? 'down' : 'flat'}">${diff > 0 ? '+' : ''}${diff.toFixed(2)}%</div><div class="metric-note">Index ${benchPct > 0 ? '+' : ''}${benchPct.toFixed(2)}% this season</div>`);
      }
    }
    setHtml(byId('trainLegend'), html`<span><i class="legend-dot" style="background:${COLORS.value}"></i>${portfolio.name}</span>${bench ? html`<span><i class="legend-dot" style="background:${COLORS.benchmark}"></i>S&P 500 (SPY)</span>` : ''}`);
    el.innerHTML = '';
    const lines = [{ key: 'value', label: portfolio.name, color: COLORS.value, area: true }];
    if (bench) lines.push({ key: 'benchmark', label: 'S&P 500 (SPY)', color: COLORS.benchmark, width: 1.75 });
    registerChart(
      createLineChart(el, {
        rows,
        lines,
        xMode: 'time',
        reference: START_CASH,
        yFormat: (v) => `$${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}K`,
        valueFormat: (v) => (Number.isFinite(v) ? currency(v) : '—'),
        xFormat: (r) => `${formatDate(r.date, { time: true })} UTC`,
        axisDate: (r) => formatAxisDate(r.date, 14 * 86_400_000),
        ariaLabel: `${portfolio.name} value this season compared with its ${currency(START_CASH, 0)} starting cash.`,
      }),
    );
  }

  let ticker = 0;
  function startCountdown() {
    clearInterval(ticker);
    ticker = setInterval(() => {
      if (!onScreen()) return clearInterval(ticker);
      if (sync()) return render();
      const el = byId('seasonCountdown');
      if (el) el.textContent = formatCountdown(seasonInfo().msLeft);
    }, 30_000);
  }

  return {
    actions,
    /** Called when the route becomes #/training (optionally with ?symbol=). */
    enter(symbol) {
      sync();
      startCountdown();
      refreshPrices();
      if (symbol && symbol !== t.ticket.symbol) setTicketSymbol(symbol);
    },
    init: () => sync(),
    mount: mountChart,
    pickSymbol: (symbol, name) => setTicketSymbol(symbol, name),
    submitTrade,
    rename(name) {
      const clean = String(name || '').trim().slice(0, 40);
      if (clean) replaceActive({ ...active(), name: clean });
      t.renaming = false;
      rerender();
    },
    onQtyInput(value) {
      t.ticket.qty = value;
      patchEstimate();
    },
  };
}
