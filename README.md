# Aperture by Oakridge Partners

Aperture is a securities research web app. You search a U.S. public company and get its market history, SEC filings, valuation context, dividends and AI-assisted evidence review. It is a static site with no build step, served by GitHub Pages at `aperture.oakridgepartners.ca` (see `CNAME`). Data comes from the Aperture API, a Cloudflare Worker.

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

| Device  | Width        | Navigation          | Company workspace                                   | Assistant                 |
|---------|--------------|---------------------|-----------------------------------------------------|---------------------------|
| mobile  | < 768px      | Bottom tab bar      | Single column; chart → metrics → research paths     | Modal bottom sheet, swipe to close |
| tablet  | 768–1199px   | Floating pill bar   | Chart workspace + sticky metrics column             | Modal wide sheet          |
| desktop | ≥ 1200px     | Left rail           | Wide chart + sticky metrics and latest-filings column | Docked panel (non-modal; the workspace reflows) |

The app re-renders when the device class, orientation or primary input (touch / pointer) changes. Charts redraw at their real pixel size whenever the container resizes.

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
  format.js                Number/date formatting
  dom.js                   Auto-escaping html`` templates, URL sanitizing
  components/              chart, assistant, typeahead, markdown, toast
  views/                   One module per screen
tests/                     node:test unit tests
```

## API contract

| Endpoint | Used for |
|---|---|
| `GET /api/health` | Status pill (`priceProvider`, `ai`) |
| `GET /api/search?q=` | Typeahead and search results (`results[].symbol/name`) |
| `GET /api/company?symbol=` | Company, quote, analytics, XBRL financials, filings, sources |
| `GET /api/market-history?symbol=&range=` | `history[].date|datetime, close` for `1D 1W 1M 1Y 5Y 10Y ALL` |
| `POST /api/ai` | `{symbol, question, selectedDate, selectedRange, context}` → `{answer}` |

Aperture is a research tool. Nothing in it is investment advice.
