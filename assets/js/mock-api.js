/**
 * Offline demo API (enabled with `?demo` in the URL). Generates deterministic
 * synthetic data with the same shape as the live API so the UI can be
 * developed, reviewed and tested without network access. Figures are
 * synthetic and clearly labelled as such in the UI.
 */
const COMPANIES = [
  { symbol: 'DEMO', name: 'Demo Industries Inc.', price: 142.3, shares: 2.4e9, assets: 210e9, income: 18e9, div: 0.62, sic: 'Semiconductors & Related Devices', exchange: 'NASDAQ' },
  { symbol: 'NVDA', name: 'NVIDIA Corp (demo data)', price: 131.8, shares: 24.5e9, assets: 111e9, income: 72e9, div: 0.04, sic: 'Semiconductors & Related Devices', exchange: 'NASDAQ' },
  { symbol: 'AAPL', name: 'Apple Inc. (demo data)', price: 228.4, shares: 15.1e9, assets: 365e9, income: 94e9, div: 1.0, sic: 'Electronic Computers', exchange: 'NASDAQ' },
  { symbol: 'MSFT', name: 'Microsoft Corp (demo data)', price: 421.2, shares: 7.43e9, assets: 512e9, income: 88e9, div: 3.32, sic: 'Services-Prepackaged Software', exchange: 'NASDAQ' },
  { symbol: 'KO', name: 'Coca-Cola Co (demo data)', price: 63.1, shares: 4.31e9, assets: 100e9, income: 10.6e9, div: 1.94, sic: 'Bottled & Canned Soft Drinks', exchange: 'NYSE' },
];

function rng(seed) {
  let s = 0;
  for (const c of seed) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      const e = new Error('aborted');
      e.name = 'AbortError';
      reject(e);
    });
  });

const find = (symbol) => COMPANIES.find((c) => c.symbol === String(symbol).toUpperCase());
const NOW = Date.UTC(2026, 10, 27, 21, 0, 0);
const DAY = 86_400_000;

function dailySeries(c, years) {
  const rand = rng(c.symbol + 'daily');
  const days = Math.round(years * 365);
  const out = [];
  let p = c.price;
  const back = [];
  for (let i = 0; i < days; i += 1) {
    const t = NOW - i * DAY;
    const wd = new Date(t).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    back.push({ t, p });
    p = p / (1 + (rand() - 0.47) * 0.035);
  }
  for (const b of back.reverse()) out.push({ date: new Date(b.t).toISOString().slice(0, 10), close: +b.p.toFixed(2) });
  return out;
}

function intraday(c, days) {
  const rand = rng(c.symbol + 'intra' + days);
  const out = [];
  let p = c.price;
  const step = days > 1 ? 30 : 5;
  for (let d = 0; d < days + 3 && out.length < (days * 390) / step; d += 1) {
    const dayT = NOW - d * DAY;
    const wd = new Date(dayT).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    for (let m = 390; m >= 0; m -= step) {
      const t = Date.UTC(new Date(dayT).getUTCFullYear(), new Date(dayT).getUTCMonth(), new Date(dayT).getUTCDate(), 14, 30) + m * 60000;
      out.push({ t, p });
      p = p / (1 + (rand() - 0.5) * 0.004);
    }
  }
  return out
    .reverse()
    .map((x) => ({ datetime: new Date(x.t).toISOString().slice(0, 16).replace('T', ' ') + ':00', close: +x.p.toFixed(2) }));
}

function quarterEnds(years) {
  const out = [];
  const end = new Date(NOW);
  let y = end.getUTCFullYear();
  let q = Math.floor(end.getUTCMonth() / 3) - 1;
  for (let i = 0; i < years * 4; i += 1) {
    if (q < 0) {
      q = 3;
      y -= 1;
    }
    const month = q * 3 + 2;
    const last = new Date(Date.UTC(y, month + 1, 0));
    out.push({ date: last.toISOString().slice(0, 10), fy: y, fp: `Q${q + 1}` });
    q -= 1;
  }
  return out.reverse();
}

function company(c) {
  const rand = rng(c.symbol + 'fund');
  const quarters = quarterEnds(16);
  const growth = (i) => 0.45 + (0.55 * (i + 1)) / quarters.length;
  const assets = quarters.map((q, i) => ({ end: q.date, val: Math.round(c.assets * growth(i) * (0.97 + rand() * 0.06)), form: q.fp === 'Q4' ? '10-K' : '10-Q', fp: q.fp }));
  const shares = quarters.map((q, i) => ({ end: q.date, val: Math.round(c.shares * (1.06 - 0.06 * (i / quarters.length))), form: '10-Q', fp: q.fp }));
  const annualEnds = quarters.filter((q) => q.fp === 'Q4');
  const netIncome = annualEnds.map((q, i) => ({ end: q.date, val: Math.round(c.income * (0.4 + (0.6 * (i + 1)) / annualEnds.length)), form: '10-K', fp: 'FY' }));
  const dividends = quarters.slice(-12).map((q, i) => ({ end: q.date, val: +((c.div / 4) * (0.85 + (0.15 * i) / 12)).toFixed(3), form: '10-Q', fp: q.fp }));
  const marketCap = c.price * c.shares;
  const eps = c.income / c.shares;
  const forms = ['10-Q', '8-K', '4', '10-K', '8-K', 'DEF 14A', '10-Q', 'S-8', '8-K', 'SC 13G'];
  return {
    symbol: c.symbol,
    demo: true,
    company: { name: c.name, exchanges: [c.exchange], sicDescription: c.sic, cik: '0000000000' },
    market: { available: true, provider: 'Demo data generator', quote: { close: c.price, percentChange: +((rand() - 0.45) * 3).toFixed(2), datetime: new Date(NOW).toISOString() } },
    analytics: {
      marketCap,
      pe: marketCap / c.income,
      peBasis: 'Price ÷ trailing annual diluted EPS',
      dividendYield: c.div / c.price,
      dividendPerShareAnnual: c.div,
      payoutRatio: c.div / eps,
      totalAssets: c.assets,
      marketToAssets: marketCap / c.assets,
      sharesOutstanding: c.shares,
    },
    financials: { assets: { instants: assets }, sharesOutstanding: { instants: shares }, netIncome: { annual: netIncome }, dividendPerShare: { quarterly: dividends } },
    sources: { secCompanyFacts: 'https://www.sec.gov/edgar/search/', secSubmissions: 'https://www.sec.gov/edgar/search/', marketProvider: 'https://www.sec.gov/' },
    filings: forms.map((form, i) => ({
      form,
      filingDate: new Date(NOW - (i * 19 + 3) * DAY).toISOString().slice(0, 10),
      description: `${form} filing (demo)`,
      url: 'https://www.sec.gov/edgar/search/',
    })),
  };
}

export function createMockApi() {
  return {
    async health(opts) {
      await sleep(150, opts?.signal);
      return { ok: true, priceProvider: 'demo', ai: true, demo: true };
    },
    async search(query, opts) {
      await sleep(250, opts?.signal);
      const q = String(query).toLowerCase();
      return { results: COMPANIES.filter((c) => c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)).map(({ symbol, name }) => ({ symbol, name })) };
    },
    async company(symbol, opts) {
      await sleep(450, opts?.signal);
      const c = find(symbol);
      if (!c) throw Object.assign(new Error(`No company found for ${symbol}`), { name: 'ApiError', status: 404 });
      return company(c);
    },
    async history(symbol, range, opts) {
      await sleep(350, opts?.signal);
      const c = find(symbol);
      if (!c) throw Object.assign(new Error('Unknown symbol'), { name: 'ApiError', status: 404 });
      if (range === '1D') return { history: intraday(c, 1) };
      if (range === '1W') return { history: intraday(c, 5) };
      const years = { '1M': 1 / 12, '1Y': 1, '5Y': 5, '10Y': 10, ALL: 15 }[range] ?? 1;
      const daily = dailySeries(c, 15);
      const cutoff = NOW - years * 365 * DAY;
      let rows = daily.filter((r) => Date.parse(r.date) >= cutoff);
      if (years >= 5) rows = rows.filter((_, i) => i % 5 === 0 || i === rows.length - 1);
      return { history: rows };
    },
    async ask(payload, opts) {
      await sleep(900, opts?.signal);
      return {
        answer: `**Demo response** — the live AI endpoint is not used in demo mode.\n\nQuestion received for **${payload.symbol}** (${payload.selectedRange}${payload.selectedDate ? `, ${payload.selectedDate}` : ''}):\n\n> ${payload.question}\n\n### What a live answer covers\n- Evidence drawn from SEC filings and market data supplied by the server\n- Descriptive context only, with no investment recommendations\n- Clear statements when evidence is insufficient`,
      };
    },
  };
}
