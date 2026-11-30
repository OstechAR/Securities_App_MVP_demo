/**
 * Application-wide constants. Keep breakpoints in sync with the inline
 * bootstrap script in index.html (it runs before modules load to avoid a
 * layout flash).
 */
export const API_BASE = 'https://oakride-api.ericfrancaturner.workers.dev';

export const RANGES = Object.freeze(['1D', '1W', '1M', '1Y', '5Y', '10Y', 'ALL']);
export const DEFAULT_RANGE = '1Y';
/** Ranges whose history is intraday / too short to contain a reporting period. */
export const SHORT_RANGES = Object.freeze(new Set(['1D', '1W', '1M']));
export const INTRADAY_RANGES = Object.freeze(new Set(['1D', '1W']));

/** Device classes are width based: mobile < 768 <= tablet < 1200 <= desktop. */
export const BREAKPOINTS = Object.freeze({ tablet: 768, desktop: 1200 });

export const REQUEST_TIMEOUT_MS = 25_000;
export const AI_TIMEOUT_MS = 60_000;
export const HEALTH_INTERVAL_MS = 120_000;

/** Max distance when matching a reporting date to a market price. */
export const PRICE_MATCH_TOLERANCE_DAYS = 10;

export const QUICK_PICKS = Object.freeze(['AAPL', 'MSFT', 'NVDA', 'JPM', 'KO', 'XOM']);
export const RECENT_LIMIT = 6;
