# Aperture by Oakridge Partners

Aperture is a securities research web app. You search a U.S. public company and get its market history, news and SEC announcements, quarterly and annual reports, financial statements, valuation context and dividends. Every figure links to its source. A training zone lets you build practice portfolios with virtual cash at real market prices. It is a static site with no build step, served by GitHub Pages at `aperture.oakridgepartners.ca` (see `CNAME`). Data comes from the Aperture API, a Cloudflare Worker.

## Run locally

```bash
npm install
```

```bash
npm start            # http://localhost:5173
```

Add `?demo` to the URL (`http://localhost:5173/?demo`) to use the built-in offline data generator. The UI then works without the API. Demo figures are synthetic, and a banner on every screen says so.

```bash
npm run check        # ESLint + unit tests (also run in CI)
```

## Device layouts

The app deliberately behaves differently on each device class. `assets/js/device.js` classifies the viewport and sets `<html data-device>`. The breakpoints live in `assets/js/config.js`, and the inline bootstrap in `index.html` mirrors them.

| Device  | Width        | Navigation          | Company workspace                                   | Other differences         |
|---------|--------------|---------------------|-----------------------------------------------------|---------------------------|
| mobile  | < 768px      | Bottom tab bar (5 sections) + scrollable section tabs | Single column; chart → metrics → key documents → announcements | Reports grid as per-year lists; latest 3 periods in financial tables |
| tablet  | 768–1199px   | Floating pill bar   | Chart workspace + sticky metrics/documents column   | Two-column link and source grids |
| desktop | ≥ 1200px     | Left rail with every section | Wide chart + announcements, sticky metrics and key documents | Full fiscal-quarter table, sticky side panels |

The app re-renders when the device class, orientation or primary input (touch / pointer) changes. Charts redraw at their real pixel size whenever the container resizes.

## Training zone

`#/training` lets a visitor assemble up to three dummy portfolios and see how they would perform on the real market.

- Each portfolio starts a season with $100,000 of virtual cash. Orders fill at the latest price from `/api/market-history` (last 1D bar, falling back to the last close). Fractional shares are allowed; there are no fees and no short selling.
- Seasons are fixed 14-day windows starting Monday 00:00 UTC, the same for everyone. When a season ends, every portfolio resets and its result is kept under "Past seasons".
- The season chart replays the trade log against each holding's price history and compares it with SPY when the API can price it.
- Everything is stored in the visitor's browser (`localStorage`); nothing is sent to a server, so portfolios don't follow a visitor across devices.

The rules live in `assets/js/training.js` (pure and unit-tested); `training-controller.js` handles quotes, storage and the chart.

## Market prices

Prices come from the API's market data provider (Twelve Data), on its free plan. That plan allows about 8 requests a minute and 800 a day, shared by every visitor. `assets/js/market-data.js` keeps the app working inside that limit:

- Price history is saved in memory and in the browser (`localStorage`). A saved answer is reused for 2-15 minutes while the US market is open, and for hours while it is closed.
- Requests go through a queue. When the API answers "rate limit reached", the queue pauses, waits for the limit to refill and retries by itself. The chart shows a "Market data is busy" message meanwhile.
- If the limit doesn't lift, the last saved prices are shown and labelled as saved.
- The training zone takes each holding's current price from the same daily history its chart uses, so one request serves both.

The limit is per API key, so this protects each visitor's session but cannot add capacity. Caching in the Worker, or a provider with a higher free limit, is the way to serve more visitors.

## Project layout

```
index.html                 App shell (top bar, navigation, mount points)
assets/css/app.css         Design tokens, components and per-device layouts
assets/js/
  main.js                  Controller: routing, loading, rendering, actions
  config.js                Constants (API base, ranges, breakpoints)
  api.js                   API client (timeouts, cancellation, error mapping)
  mock-api.js              Offline demo data (?demo)
  router.js                Hash routes: #/c/NVDA/compare etc.
  series.js                Pure data alignment (market cap vs assets, P/E, dividends)
  filings.js               8-K item labels, filing categories, fiscal-quarter mapping
  financials.js            Multi-period statements and derived ratios from XBRL facts
  links.js                 Outbound news / SEC research links
  training.js              Training-zone rules: seasons, orders, valuation, replay
  training-controller.js   Training-zone quotes, persistence and chart
  market-data.js           Price history: saved answers, request queue, rate-limit retry
  format.js                Number/date formatting
  dom.js                   Auto-escaping html`` templates, URL sanitizing
  components/              chart, typeahead, toast
  views/                   One module per screen
tests/                     node:test unit tests
```

## API contract

| Endpoint | Used for |
|---|---|
| `GET /api/health` | Status pill (`priceProvider`); `news: true` enables the headlines feed |
| `GET /api/search?q=` | Typeahead and search results (`results[].symbol/name`) |
| `GET /api/company?symbol=` | Company, quote, analytics, XBRL financials, filings, sources |
| `GET /api/market-history?symbol=&range=` | `history[].date|datetime, close` for `1D 1W 1M 1Y 5Y 10Y ALL` |
| `GET /api/news?symbol=` | Optional. `{articles: [{title, url, source, publishedAt, summary?}]}`; only called when health reports `news: true` |

Filings are read from `company.filings[]` (`form`, `filingDate`, `url`, and when present `reportDate` and `items`). `reportDate` places 10-Q/10-K reports in the fiscal-quarter grid, and `items` (e.g. `"2.02,9.01"`) labels 8-K announcements. `company.fiscalYearEnd` (`"MMDD"`) and `company.cik` are used when present.

Aperture is a research tool. Nothing in it is investment advice.
