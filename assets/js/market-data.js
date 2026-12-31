/**
 * Price-history service that makes a small free data plan dependable.
 *
 * The market data provider behind the API allows only a handful of requests
 * per minute, shared by every visitor. Asking for more returns a "rate limit"
 * error. This layer spends those requests carefully:
 *
 *  - Answers are kept in memory and in the browser's storage, so repeat views
 *    cost nothing. How long an answer is trusted depends on the range and on
 *    whether the US market is open (prices can't change while it is closed).
 *  - Requests go through a queue. When the provider reports its limit, the
 *    queue pauses, waits for the limit to refill and retries by itself.
 *  - If the limit still isn't lifted, the last saved answer is returned and
 *    marked stale, instead of an error.
 *
 * No DOM access: storage, clock and timers are injected so it is unit-tested.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Waits between retries after a rate-limit answer (the limit refills each minute). */
export const RETRY_DELAYS_MS = [12_000, 25_000, 45_000, 60_000];
const MAX_CONCURRENT = 2;
const STORAGE_MAX_ENTRIES = 40;
const INDEX_KEY = 'hist:index';

export function isRateLimitError(error) {
  return error?.status === 429 || /rate limit|too many requests|credits/i.test(String(error?.message || ''));
}

const etParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

/** Regular US session, with a margin either side for late prints. Holidays are not modelled. */
export function isUsMarketOpen(now = Date.now()) {
  const parts = Object.fromEntries(etParts.formatToParts(now).map((p) => [p.type, p.value]));
  if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return false;
  const minutes = (Number(parts.hour) % 24) * 60 + Number(parts.minute);
  return minutes >= 9 * 60 + 25 && minutes <= 16 * 60 + 20;
}

const OPEN_TTL = { '1D': 2 * MINUTE, '1W': 5 * MINUTE, '1M': 5 * MINUTE, '1Y': 15 * MINUTE };
const LONG_TTL = 6 * HOUR;
const CLOSED_TTL = 3 * HOUR;

/** How long a saved answer for `range` is considered current. */
export function historyTtl(range, now = Date.now()) {
  if (!(range in OPEN_TTL)) return LONG_TTL;
  return isUsMarketOpen(now) ? OPEN_TTL[range] : CLOSED_TTL;
}

const pack = (rows) => rows.map((r) => [r.t, r.close, r.date]);
const unpack = (rows) => (Array.isArray(rows) ? rows.filter((r) => Array.isArray(r) && Number.isFinite(r[0]) && Number.isFinite(r[1])).map(([t, close, date]) => ({ t, close, date })) : []);

/**
 * @param fetchHistory (symbol, range) => Promise<rows>   rows: [{ t, close, date }]
 * @param storage      { read(key, fallback), write(key, value), remove(key) }  (optional)
 * @param schedule     (fn, ms) => void                    defaults to setTimeout
 * @param onStatus     ({ state: 'waiting', retryInMs } | { state: 'ok' }) => void
 */
export function createMarketData({ fetchHistory, storage = null, now = () => Date.now(), schedule = (fn, ms) => setTimeout(fn, ms), onStatus = () => {} }) {
  const memory = new Map(); // key -> { rows, at }
  const inflight = new Map(); // key -> Promise
  const meta = new Map(); // key -> { at, stale }
  const queue = [];
  let active = 0;
  let pausedUntil = 0;
  let wakeScheduled = false;

  const keyOf = (symbol, range) => `${symbol}|${range}`;

  function readStored(key) {
    if (!storage) return null;
    const hit = storage.read(`hist:${key}`, null);
    if (!hit || !Number.isFinite(hit.at)) return null;
    const rows = unpack(hit.rows);
    return rows.length ? { rows, at: hit.at } : null;
  }

  function writeStored(key, entry) {
    if (!storage || !entry.rows.length) return;
    const index = (storage.read(INDEX_KEY, []) || []).filter((k) => typeof k === 'string' && k !== key);
    index.push(key);
    while (index.length > STORAGE_MAX_ENTRIES) storage.remove(`hist:${index.shift()}`);
    const saved = storage.write(`hist:${key}`, { at: entry.at, rows: pack(entry.rows) });
    if (saved === false) {
      // Out of space: drop the oldest half and try once more.
      for (const old of index.splice(0, Math.ceil(index.length / 2))) storage.remove(`hist:${old}`);
      if (!index.includes(key)) index.push(key);
      storage.write(`hist:${key}`, { at: entry.at, rows: pack(entry.rows) });
    }
    storage.write(INDEX_KEY, index);
  }

  function cached(key) {
    let hit = memory.get(key);
    if (!hit) {
      hit = readStored(key);
      if (hit) memory.set(key, hit);
    }
    return hit || null;
  }

  function pump() {
    if (!queue.length) return;
    const wait = pausedUntil - now();
    if (wait > 0) {
      if (!wakeScheduled) {
        wakeScheduled = true;
        schedule(() => {
          wakeScheduled = false;
          pump();
        }, wait);
      }
      return;
    }
    while (active < MAX_CONCURRENT && queue.length && pausedUntil <= now()) {
      const task = queue.shift();
      active += 1;
      fetchHistory(task.symbol, task.range).then(
        (rows) => {
          active -= 1;
          if (!queue.some((t) => t.attempt > 0)) onStatus({ state: 'ok' });
          task.resolve(rows);
          pump();
        },
        (error) => {
          active -= 1;
          if (isRateLimitError(error) && task.attempt < RETRY_DELAYS_MS.length) {
            const delay = RETRY_DELAYS_MS[task.attempt];
            task.attempt += 1;
            pausedUntil = Math.max(pausedUntil, now() + delay);
            queue.unshift(task); // keep its place at the front
            onStatus({ state: 'waiting', retryInMs: pausedUntil - now() });
          } else {
            if (isRateLimitError(error)) error.rateLimited = true;
            task.reject(error);
          }
          pump();
        },
      );
    }
  }

  function enqueue(symbol, range) {
    return new Promise((resolve, reject) => {
      queue.push({ symbol, range, attempt: 0, resolve, reject });
      pump();
    });
  }

  /** Rows for symbol/range. Never rejects while a saved copy exists. */
  function get(symbol, range, { fresh = false } = {}) {
    const key = keyOf(symbol, range);
    const hit = cached(key);
    if (hit && !fresh && now() - hit.at < historyTtl(range, now())) {
      meta.set(key, { at: hit.at, stale: false });
      return Promise.resolve(hit.rows);
    }
    if (inflight.has(key)) return inflight.get(key);
    const promise = enqueue(symbol, range)
      .then((rows) => {
        const entry = { rows, at: now() };
        memory.set(key, entry);
        writeStored(key, entry);
        meta.set(key, { at: entry.at, stale: false });
        return rows;
      })
      .catch((error) => {
        const saved = cached(key);
        if (saved) {
          meta.set(key, { at: saved.at, stale: true });
          return saved.rows;
        }
        if (error?.rateLimited) {
          error.message = 'Market data is busy: the free data plan allows only a few requests per minute. Please try again in a minute.';
        }
        throw error;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  }

  return {
    get,
    /** { at, stale } for the last answer returned for symbol/range. */
    info: (symbol, range) => meta.get(keyOf(symbol, range)) || null,
    /** True while the queue is paused waiting for the provider's limit to refill. */
    isWaiting: () => pausedUntil > now() && queue.length > 0,
  };
}
