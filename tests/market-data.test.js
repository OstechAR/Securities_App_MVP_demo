import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RETRY_DELAYS_MS, createMarketData, historyTtl, isRateLimitError, isUsMarketOpen } from '../assets/js/market-data.js';

const rows = (close) => [{ t: 1, close, date: '2026-01-02' }, { t: 2, close: close + 1, date: '2026-01-05' }];
const limitError = () => Object.assign(new Error('Market data provider rate limit reached. Please try again shortly.'), { status: 500 });
const tick = () => new Promise((r) => setImmediate(r));

function memoryStorage() {
  const map = new Map();
  return {
    map,
    read: (k, fallback) => (map.has(k) ? JSON.parse(map.get(k)) : fallback),
    write: (k, v) => (map.set(k, JSON.stringify(v)), true),
    remove: (k) => map.delete(k),
  };
}

/** Manual clock + timers so retries can be stepped through. */
function harness(fetchHistory, storage = null) {
  const clock = { t: Date.UTC(2026, 0, 7, 15, 0) }; // Wednesday 10:00 ET, market open
  const timers = [];
  const statuses = [];
  const svc = createMarketData({
    fetchHistory,
    storage,
    now: () => clock.t,
    schedule: (fn, ms) => timers.push({ fn, at: clock.t + ms }),
    onStatus: (s) => statuses.push(s.state),
  });
  const advance = async (ms) => {
    clock.t += ms;
    for (const timer of timers.splice(0).sort((a, b) => a.at - b.at)) {
      if (timer.at <= clock.t) timer.fn();
      else timers.push(timer);
    }
    await tick();
  };
  return { svc, clock, advance, statuses };
}

test('rate-limit errors are recognised from the API message', () => {
  assert.equal(isRateLimitError(limitError()), true);
  assert.equal(isRateLimitError({ status: 429 }), true);
  assert.equal(isRateLimitError(new Error('Ticker not found')), false);
});

test('market hours and cache lifetimes', () => {
  const open = Date.UTC(2026, 0, 7, 15, 0); // Wed 10:00 ET
  const evening = Date.UTC(2026, 0, 8, 1, 0); // Wed 20:00 ET
  const saturday = Date.UTC(2026, 0, 10, 15, 0);
  assert.equal(isUsMarketOpen(open), true);
  assert.equal(isUsMarketOpen(evening), false);
  assert.equal(isUsMarketOpen(saturday), false);
  assert.equal(historyTtl('1D', open), 2 * 60_000);
  assert.ok(historyTtl('1D', saturday) > 60 * 60_000); // prices can't move while closed
  assert.equal(historyTtl('ALL', open), historyTtl('ALL', saturday));
});

test('answers are reused until they expire, and concurrent callers share one request', async () => {
  let calls = 0;
  const { svc, advance } = harness(async () => rows((calls += 1)));
  const [a, b] = await Promise.all([svc.get('KO', '1D'), svc.get('KO', '1D')]);
  assert.equal(calls, 1);
  assert.equal(a, b);
  await svc.get('KO', '1D');
  assert.equal(calls, 1);
  await advance(3 * 60_000); // past the 2-minute lifetime while the market is open
  assert.equal((await svc.get('KO', '1D'))[0].close, 2);
  await svc.get('KO', '1D', { fresh: true });
  assert.equal(calls, 3);
});

test('a rate-limited request waits and retries by itself', async () => {
  let calls = 0;
  const { svc, advance, statuses } = harness(async () => {
    calls += 1;
    if (calls <= 2) throw limitError();
    return rows(10);
  });
  const pending = svc.get('KO', '1M');
  await tick();
  assert.equal(calls, 1);
  assert.equal(svc.isWaiting(), true);
  await advance(RETRY_DELAYS_MS[0] - 1000);
  assert.equal(calls, 1); // still waiting
  await advance(1000);
  assert.equal(calls, 2); // retried, limited again
  await advance(RETRY_DELAYS_MS[1]);
  assert.equal((await pending)[0].close, 10);
  assert.deepEqual(statuses, ['waiting', 'waiting', 'ok']);
  assert.equal(svc.info('KO', '1M').stale, false);
});

test('other requests queue behind the pause instead of burning more of the limit', async () => {
  const seen = [];
  let limited = true;
  const { svc, advance } = harness(async (symbol) => {
    seen.push(symbol);
    if (limited) throw limitError();
    return rows(1);
  });
  const first = svc.get('A', '1M');
  await tick();
  const second = svc.get('B', '1M');
  await tick();
  assert.deepEqual(seen, ['A']); // B was not sent while paused
  limited = false;
  await advance(RETRY_DELAYS_MS[0]);
  await Promise.all([first, second]);
  assert.deepEqual(seen, ['A', 'A', 'B']);
});

test('when retries run out, the saved copy is returned and marked stale', async () => {
  const storage = memoryStorage();
  let fail = false;
  const { svc, advance } = harness(async () => {
    if (fail) throw limitError();
    return rows(5);
  }, storage);
  await svc.get('KO', '1D');
  fail = true;
  await advance(10 * 60_000);
  const pending = svc.get('KO', '1D');
  await tick(); // let the first attempt fail
  for (const d of RETRY_DELAYS_MS) await advance(d);
  assert.equal((await pending)[0].close, 5);
  assert.equal(svc.info('KO', '1D').stale, true);
});

test('with nothing saved, exhausted retries give a plain-language error', async () => {
  const { svc, advance } = harness(async () => {
    throw limitError();
  });
  const pending = svc.get('KO', '1D');
  const settled = pending.then(() => null, (e) => e);
  await tick();
  for (const d of RETRY_DELAYS_MS) await advance(d);
  assert.match((await settled).message, /free data plan/);
});

test('other errors fail immediately without retrying', async () => {
  let calls = 0;
  const { svc } = harness(async () => {
    calls += 1;
    throw new Error('Ticker ZZZZ not found');
  });
  await assert.rejects(svc.get('ZZZZ', '1D'), /not found/);
  assert.equal(calls, 1);
});

test('saved prices survive a reload and old entries are evicted', async () => {
  const storage = memoryStorage();
  let calls = 0;
  const first = harness(async () => rows((calls += 1)), storage);
  await first.svc.get('KO', '1Y');
  // a new page load: fresh service, same browser storage
  const second = harness(async () => rows((calls += 1)), storage);
  assert.equal((await second.svc.get('KO', '1Y'))[0].close, 1);
  assert.equal(calls, 1);
  for (let i = 0; i < 45; i += 1) await second.svc.get(`S${i}`, '1Y');
  assert.equal([...storage.map.keys()].filter((k) => k.startsWith('hist:') && k !== 'hist:index').length, 40);
  assert.equal(storage.map.has('hist:KO|1Y'), false); // oldest dropped
});

test('corrupt saved data is ignored', async () => {
  const storage = memoryStorage();
  storage.map.set('hist:KO|1D', JSON.stringify({ at: 'x', rows: 'nope' }));
  const { svc } = harness(async () => rows(7), storage);
  assert.equal((await svc.get('KO', '1D'))[0].close, 7);
});
