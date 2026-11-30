/**
 * Aperture application controller: routing, data loading, rendering and
 * event delegation. Views are pure functions of state that return escaped
 * HTML; charts are mounted after each render.
 */
import { createApi, isAbort } from './api.js';
import { createLineChart } from './components/chart.js';
import { showToast } from './components/toast.js';
import { enhanceTypeaheads } from './components/typeahead.js';
import { API_BASE, DEFAULT_RANGE, HEALTH_INTERVAL_MS, INTRADAY_RANGES, QUICK_PICKS, RANGES, RECENT_LIMIT } from './config.js';
import { watchDevice } from './device.js';
import { byId, html, setHtml } from './dom.js';
import { compactCurrency, formatAxisDate, formatDate } from './format.js';
import { buildHash, navigate, normalizeSymbol, parseHash, SECTIONS } from './router.js';
import { buildCompareSeries, buildPESeries, compareTrend, indexRows, normalizeHistory, summarizeHistory } from './series.js';
import { readJSON, writeJSON } from './storage.js';
import { companyLoading, errorBlock, loadingBlock, noCompany } from './views/common.js';
import { COMPARE_COLORS, compareContext, compareView, trendPanel } from './views/compare.js';
import { companyView, priceContext, priceStats } from './views/company.js';
import { homeView } from './views/home.js';
import { researchView } from './views/research.js';
import { searchView } from './views/search.js';
import { documentsView } from './views/documents.js';
import { financialsView } from './views/financials.js';
import { newsView } from './views/news.js';
import { valuationView } from './views/valuation.js';

const DEMO = new URLSearchParams(location.search).has('demo');

/* ------------------------------------------------------------------ state */

const state = {
  route: { view: 'home' },
  device: null,
  demo: DEMO,
  quickPicks: DEMO ? ['DEMO', 'NVDA', 'AAPL', 'MSFT', 'KO'] : QUICK_PICKS,
  focusSearch: false,
  health: { status: 'checking', label: 'Checking API' },
  search: { query: '', status: 'idle', results: [], error: null },
  company: { symbol: null, status: 'idle', data: null, error: null },
  range: RANGES.includes(readJSON('range', DEFAULT_RANGE)) ? readJSON('range', DEFAULT_RANGE) : DEFAULT_RANGE,
  compareMode: 'actual',
  /** Selected point per chart, stored by timestamp so it survives re-renders. */
  selection: { price: null, compare: null, pe: null },
  filings: { filter: 'all', limit: 15, query: '' },
  news: { status: 'idle', items: [] },
  newsFilter: 'all',
  finPeriod: 'annual',
  checklist: {},
  newsSupported: false,
  recent: readJSON('recent', []).filter((r) => r && normalizeSymbol(r.symbol)),
};

let api;
const historyCache = new Map(); // `${symbol}|${range}` -> Promise<rows>
const charts = new Set();
let companyController = null;
let searchController = null;
let renderToken = 0;

const screen = byId('screen');

/* --------------------------------------------------------------- loading */

function getHistory(symbol, range) {
  const key = `${symbol}|${range}`;
  if (!historyCache.has(key)) {
    const promise = api
      .history(symbol, range)
      .then((d) => normalizeHistory(d.history))
      .catch((error) => {
        historyCache.delete(key); // allow retry
        throw error;
      });
    historyCache.set(key, promise);
  }
  return historyCache.get(key);
}

async function loadCompany(symbol) {
  companyController?.abort();
  const controller = new AbortController();
  companyController = controller;
  for (const key of historyCache.keys()) if (!key.startsWith(`${symbol}|`)) historyCache.delete(key);
  state.company = { symbol, status: 'loading', data: null, error: null };
  state.selection = { price: null, compare: null, pe: null };
  state.filings = { filter: 'all', limit: 15, query: '' };
  state.newsFilter = 'all';
  state.news = { status: state.newsSupported ? 'idle' : 'unsupported', items: [] };
  state.checklist = readJSON(`checklist:${symbol}`, {});
  render();
  try {
    const data = await api.company(symbol, { signal: controller.signal });
    if (companyController !== controller) return;
    data.symbol = normalizeSymbol(data.symbol) || symbol;
    state.company = { symbol, status: 'ready', data, error: null };
    rememberRecent(data);
    getHistory(symbol, state.range).catch(() => {}); // warm the chart
    if (state.newsSupported) loadNews(symbol);
  } catch (error) {
    if (isAbort(error) || companyController !== controller) return;
    state.company = { symbol, status: 'error', data: null, error: error.message };
  }
  render();
}

async function loadNews(symbol) {
  state.news = { status: 'loading', items: [] };
  try {
    const d = await api.news(symbol);
    if (state.company.symbol !== symbol) return;
    state.news = { status: 'ready', items: Array.isArray(d.articles) ? d.articles : Array.isArray(d.news) ? d.news : [] };
  } catch (error) {
    if (state.company.symbol !== symbol || isAbort(error)) return;
    state.news = { status: 'error', items: [] };
  }
  if (state.route.view === 'news') render();
}

async function runSearch(query) {
  searchController?.abort();
  const controller = new AbortController();
  searchController = controller;
  state.search = { query, status: 'loading', results: [], error: null };
  render();
  try {
    const data = await api.search(query, { signal: controller.signal });
    if (searchController !== controller) return;
    const results = (data.results || []).filter((r) => normalizeSymbol(r?.symbol));
    state.search = { query, status: 'ready', results, error: null };
    const exact = results.find((r) => r.symbol.toUpperCase() === query.toUpperCase());
    if (exact && parseHash(location.hash).view === 'search') {
      navigate({ view: 'company', symbol: normalizeSymbol(exact.symbol) }, { replace: true });
      return;
    }
  } catch (error) {
    if (isAbort(error) || searchController !== controller) return;
    state.search = { query, status: 'error', results: [], error: error.message };
  }
  render();
}

async function checkHealth() {
  try {
    const d = await api.health();
    const label = d.demo ? 'Demo data' : d.priceProvider ? 'Live data' : 'SEC only';
    state.health = { status: 'online', label };
    const newsNow = Boolean(d.news);
    if (newsNow !== state.newsSupported) {
      state.newsSupported = newsNow;
      if (state.company.status === 'ready') {
        if (newsNow) loadNews(state.company.symbol);
        else state.news = { status: 'unsupported', items: [] };
        if (state.route.view === 'news') render();
      }
    }
  } catch {
    state.health = { status: 'offline', label: 'API offline' };
  }
  renderHealth();
}

function rememberRecent(data) {
  const entry = { symbol: data.symbol, name: data.company?.name || data.symbol };
  state.recent = [entry, ...state.recent.filter((r) => r.symbol !== entry.symbol)].slice(0, RECENT_LIMIT);
  writeJSON('recent', state.recent);
}

/* --------------------------------------------------------------- routing */

function onRouteChange({ initial = false } = {}) {
  const route = parseHash(location.hash);
  const moved = state.route.view !== route.view || state.route.symbol !== route.symbol;
  state.route = route;

  if (route.view === 'search' && !route.query) {
    navigate({ view: 'home' }, { replace: true });
    return;
  }
  const searchStale = route.view === 'search' && (route.query !== state.search.query || ['error', 'idle'].includes(state.search.status));
  const companyStale = route.symbol && (route.symbol !== state.company.symbol || state.company.status === 'error');
  if (searchStale) runSearch(route.query);
  else if (companyStale) loadCompany(route.symbol);
  else render();

  if (!initial && moved) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    focusHeading();
  }
}

function focusHeading() {
  requestAnimationFrame(() => screen.querySelector('.page-title, .hero-title')?.focus({ preventScroll: true }));
}

/* ------------------------------------------------------------- rendering */

const VIEWS = {
  home: homeView,
  search: searchView,
  company: companyView,
  news: newsView,
  documents: documentsView,
  financials: financialsView,
  compare: compareView,
  valuation: valuationView,
  research: researchView,
};
const SECTION_TITLES = {
  company: 'Overview',
  news: 'News & events',
  documents: 'Reports & filings',
  financials: 'Financial statements',
  compare: 'Market vs assets',
  valuation: 'P/E & dividends',
  research: 'Research checklist',
};

function viewContent() {
  const { view } = state.route;
  const needsCompany = view === 'company' || SECTIONS.includes(view);
  if (!needsCompany) return VIEWS[view](state);
  if (!state.route.symbol) return noCompany(state, SECTION_TITLES[view]);
  const { status, error, symbol } = state.company;
  if (status === 'loading' || status === 'idle') return companyLoading(state.route.symbol);
  if (status === 'error') {
    return html`<div class="section">${errorBlock(error || `Could not load ${symbol}.`, 'retry-company')}</div>
      <p class="muted section">Check the ticker, or <a class="text-link" href="#/">search for another company</a>.</p>`;
  }
  return VIEWS[view](state);
}

function render() {
  renderToken += 1;
  for (const c of charts) c.destroy();
  charts.clear();
  setHtml(screen, viewContent());
  screen.dataset.view = state.route.view;
  updateChrome();
  enhanceTypeaheads(document, { search: (q, o) => api.search(q, o), onPick: (symbol) => navigate({ view: 'company', symbol }) });
  if (state.focusSearch) {
    state.focusSearch = false;
    screen.querySelector('[data-autofocus]')?.focus();
  }
  if (state.company.status === 'ready' && state.route.symbol === state.company.symbol) {
    const mount = { company: mountPrice, compare: mountCompare, valuation: mountValuation }[state.route.view];
    mount?.(renderToken);
  }
}

function updateChrome() {
  const symbol = state.company.status === 'ready' ? state.company.symbol : state.route.symbol;
  const active = state.route.view === 'search' ? 'home' : state.route.view === 'company' ? 'home' : state.route.view;
  for (const link of document.querySelectorAll('[data-nav]')) {
    const target = link.dataset.nav;
    link.setAttribute('href', target === 'home' ? (symbol ? buildHash({ view: 'company', symbol }) : '#/') : buildHash({ view: target, symbol }));
    const isActive = target === active;
    link.classList.toggle('active', isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const homeLabel = document.querySelector('[data-nav="home"] .nav-label');
  if (homeLabel) homeLabel.textContent = symbol && state.company.status === 'ready' ? symbol : 'Home';
  const name = state.company.data?.company?.name;
  document.title = state.company.status === 'ready' && state.route.symbol
    ? `${state.company.symbol} · ${SECTION_TITLES[state.route.view] || ''} — Aperture`
    : state.route.view === 'search'
      ? `Search “${state.route.query}” — Aperture`
      : 'Aperture by Oakridge Partners';
  if (name) byId('screen').setAttribute('aria-label', `${name} research`);
  else byId('screen').removeAttribute('aria-label');
}

function renderHealth() {
  const el = byId('apiStatus');
  if (!el) return;
  el.dataset.status = state.health.status;
  el.querySelector('.status-label').textContent = state.health.label;
  el.title = state.health.status === 'offline' ? 'The research API is unreachable. Click to retry.' : `API status: ${state.health.label}. Click to re-check.`;
}

/* ---------------------------------------------------------------- charts */

const isCurrent = (token) => token === renderToken;

function chartLoading(el) {
  setHtml(el, loadingBlock('Loading market history…'));
}

function selectedIndex(rows, t) {
  if (t == null) return rows.length - 1;
  const i = rows.findIndex((r) => r.t === t);
  return i === -1 ? rows.length - 1 : i;
}

const axisPrice = (v) => (Math.abs(v) >= 1000 ? `$${Math.round(v).toLocaleString('en-US')}` : `$${v.toFixed(v >= 100 ? 0 : 2)}`);

async function mountPrice(token) {
  const el = byId('priceChart');
  if (!el) return;
  const { symbol } = state.company;
  const range = state.range;
  chartLoading(el);
  let rows;
  try {
    rows = await getHistory(symbol, range);
  } catch (error) {
    if (isCurrent(token)) setHtml(el, errorBlock(error.message, 'retry-history'));
    return;
  }
  if (!isCurrent(token)) return;
  if (!rows.length) {
    setHtml(el, html`<div class="state-block">No market history is available for ${range}.</div>`);
    return;
  }
  const summary = summarizeHistory(rows);
  setHtml(byId('priceStats'), priceStats(summary, range));
  el.innerHTML = '';
  const intraday = INTRADAY_RANGES.has(range);
  const chart = createLineChart(el, {
    rows,
    lines: [{ key: 'close', label: 'Close', color: '#e3c58e', area: true }],
    xMode: 'index',
    reference: summary.first.close,
    yFormat: axisPrice,
    valueFormat: (v) => (Number.isFinite(v) ? `$${v.toFixed(2)}` : '—'),
    xFormat: (r) => formatDate(r.date, { time: intraday ? true : 'auto' }),
    axisDate: (r, span) => formatAxisDate(r.date, span),
    selectedIndex: selectedIndex(rows, state.selection.price),
    ariaLabel: `${symbol} price history, ${range}. Use arrow keys to move through time.`,
    onSelect: (i, row) => {
      state.selection.price = row.t;
      setHtml(byId('priceContext'), priceContext(row, summary.first, range, state.company.data.filings));
    },
  });
  charts.add(chart);
}

async function mountCompare(token) {
  const el = byId('compareChart');
  if (!el) return;
  const { symbol, data } = state.company;
  const range = state.range;
  chartLoading(el);
  let history;
  try {
    history = await getHistory(symbol, range);
  } catch (error) {
    if (!isCurrent(token)) return;
    setHtml(el, errorBlock(error.message, 'retry-history'));
    setHtml(byId('trendPanel'), html`<p class="muted">${error.message}</p>`);
    return;
  }
  if (!isCurrent(token)) return;
  const { rows, short, reason } = buildCompareSeries(history, data.financials, data.analytics, range);
  setHtml(byId('trendPanel'), trendPanel(compareTrend(rows)));
  if (rows.length < 2) {
    const msg = reason === 'no-fundamentals' ? 'Share count or total-asset data is unavailable for this company.' : `Not enough overlapping reporting periods in ${range}. Try a longer range.`;
    setHtml(el, html`<div class="state-block">${msg}</div>`);
    return;
  }
  const indexed = state.compareMode === 'indexed';
  const plotted = indexed ? indexRows(rows, ['marketCap', 'assets']) : rows;
  const byT = new Map(rows.map((r) => [r.t, r]));
  el.innerHTML = '';
  const chart = createLineChart(el, {
    rows: plotted,
    lines: [
      { key: 'marketCap', label: 'Market cap', color: COMPARE_COLORS.marketCap, markers: !short },
      { key: 'assets', label: 'Total assets', color: COMPARE_COLORS.assets, markers: !short },
    ],
    xMode: short ? 'index' : 'time',
    reference: indexed ? 100 : undefined,
    yFormat: indexed ? (v) => v.toFixed(0) : (v) => compactCurrency(v, 1),
    valueFormat: indexed ? (v) => (Number.isFinite(v) ? v.toFixed(1) : '—') : (v) => compactCurrency(v),
    xFormat: (r) => formatDate(r.date, { time: INTRADAY_RANGES.has(range) ? true : 'auto' }),
    axisDate: (r, span) => formatAxisDate(r.date, span),
    selectedIndex: selectedIndex(plotted, state.selection.compare),
    ariaLabel: `${symbol} market capitalization versus total assets, ${range}${indexed ? ', indexed to 100' : ''}.`,
    onSelect: (i, row) => {
      state.selection.compare = row.t;
      setHtml(byId('compareContext'), compareContext(byT.get(row.t) || row, data.filings));
    },
  });
  charts.add(chart);
}

async function mountValuation(token) {
  const el = byId('peChart');
  if (!el) return;
  const { symbol, data } = state.company;
  chartLoading(el);
  let history;
  try {
    history = await getHistory(symbol, 'ALL');
  } catch (error) {
    if (isCurrent(token)) setHtml(el, errorBlock(error.message, 'retry-history'));
    return;
  }
  if (!isCurrent(token)) return;
  const rows = buildPESeries(history, data.financials);
  if (!rows.length) {
    setHtml(el, html`<div class="state-block">Not enough profitable fiscal years with matching market prices to chart P/E.</div>`);
    return;
  }
  el.innerHTML = '';
  const chart = createLineChart(el, {
    rows,
    lines: [{ key: 'pe', label: 'P/E', color: '#e3c58e', markers: true }],
    xMode: 'time',
    valueLabels: true,
    yFormat: (v) => `${v.toFixed(0)}×`,
    valueFormat: (v) => (Number.isFinite(v) ? `${v.toFixed(1)}×` : '—'),
    xFormat: (r) => `Fiscal year ended ${formatDate(r.date)}`,
    axisDate: (r) => String(r.date).slice(0, 4),
    selectedIndex: selectedIndex(rows, state.selection.pe),
    ariaLabel: `${symbol} historical annual price to earnings ratio.`,
    onSelect: (i, row) => {
      state.selection.pe = row.t;
      setHtml(
        byId('peContext'),
        html`<div class="context"><div class="context-grid"><div class="mini"><span class="mini-label">Fiscal year end</span><span class="mini-value">${formatDate(row.date)}</span></div><div class="mini"><span class="mini-label">P/E</span><span class="mini-value">${row.pe.toFixed(1)}×</span></div></div></div>`,
      );
    },
  });
  charts.add(chart);
}

/* --------------------------------------------------------------- actions */

const actions = {
  'set-range': (el) => {
    const range = el.dataset.range;
    if (!RANGES.includes(range) || range === state.range) return;
    state.range = range;
    state.selection.price = null;
    state.selection.compare = null;
    writeJSON('range', range);
    render();
  },
  'set-compare-mode': (el) => {
    const mode = el.dataset.mode === 'indexed' ? 'indexed' : 'actual';
    if (mode === state.compareMode) return;
    state.compareMode = mode;
    render();
  },
  'news-filter': (el) => {
    state.newsFilter = el.dataset.filter || 'all';
    render();
  },
  'fin-period': (el) => {
    state.finPeriod = el.dataset.period === 'quarterly' ? 'quarterly' : 'annual';
    render();
  },
  'checklist-reset': () => {
    state.checklist = {};
    writeJSON(`checklist:${state.company.symbol}`, {});
    render();
    showToast('Checklist reset.');
  },
  'retry-company': () => state.route.symbol && loadCompany(state.route.symbol),
  'retry-history': () => render(),
  'retry-search': () => runSearch(state.route.query || state.search.query),
  'health-check': () => {
    state.health = { status: 'checking', label: 'Checking API' };
    renderHealth();
    checkHealth();
  },
  'filings-filter': (el) => {
    state.filings = { ...state.filings, filter: el.dataset.filter, limit: 15 };
    render();
  },
  'filings-more': () => {
    state.filings.limit += 15;
    render();
  },
  'clear-recent': () => {
    state.recent = [];
    writeJSON('recent', []);
    render();
  },
  'focus-search': () => {
    if (state.route.view === 'home') screen.querySelector('[data-autofocus], #heroSearch')?.focus();
    else {
      state.focusSearch = true;
      navigate({ view: 'home' });
    }
  },
};

function onClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const handler = actions[el.dataset.action];
  if (!handler) return;
  e.preventDefault();
  handler(el);
}

function onChange(e) {
  const el = e.target.closest('[data-change="checklist"]');
  if (!el || state.company.status !== 'ready') return;
  state.checklist = { ...state.checklist, [el.dataset.key]: el.checked };
  writeJSON(`checklist:${state.company.symbol}`, state.checklist);
  render();
  screen.querySelector(`[data-change="checklist"][data-key="${CSS.escape(el.dataset.key)}"]`)?.focus();
}

let inputTimer;
function onInput(e) {
  const el = e.target.closest('[data-input="filing-query"]');
  if (!el) return;
  clearTimeout(inputTimer);
  inputTimer = setTimeout(() => {
    state.filings = { ...state.filings, query: el.value, limit: 15 };
    render();
    const next = byId('filingQuery');
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  }, 160);
}

function onSubmit(e) {
  const form = e.target.closest('[data-form="search"]');
  if (!form) return;
  e.preventDefault();
  const query = String(new FormData(form).get('q') || '').trim();
  if (!query) {
    form.querySelector('input')?.focus();
    return;
  }
  form.querySelector('input')?.blur();
  navigate({ view: 'search', query });
}

/* ------------------------------------------------------------------ boot */

async function boot() {
  if (DEMO) {
    const { createMockApi } = await import('./mock-api.js');
    api = createMockApi();
    document.documentElement.dataset.demo = 'true';
  } else {
    api = createApi({ base: API_BASE });
  }

  state.device = watchDevice((profile) => {
    state.device = profile;
    render();
  });

  document.addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  window.addEventListener('hashchange', () => onRouteChange());
  window.addEventListener('online', checkHealth);
  setInterval(() => document.visibilityState === 'visible' && checkHealth(), HEALTH_INTERVAL_MS);

  onRouteChange({ initial: true });
  checkHealth();
}

boot();
