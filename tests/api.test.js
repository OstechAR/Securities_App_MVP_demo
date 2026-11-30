import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createApi } from '../assets/js/api.js';

const json = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });

test('api returns parsed JSON and only sends a content type with a body', async () => {
  const calls = [];
  const api = createApi({ base: 'https://x', fetchImpl: async (url, init) => { calls.push([url, init]); return { ok: true, status: 200, json: async () => ({ results: [] }) }; } });
  await api.search('a b');
  await api.ask({ question: 'q' });
  assert.equal(calls[0][0], 'https://x/api/search?q=a%20b');
  assert.equal(calls[0][1].headers, undefined);
  assert.equal(calls[1][1].method, 'POST');
  assert.equal(calls[1][1].headers['Content-Type'], 'application/json');
});

test('api surfaces server error messages', async () => {
  const api = createApi({ base: '', fetchImpl: json(404, { error: 'Unknown symbol' }) });
  await assert.rejects(api.company('ZZZ'), (e) => e instanceof ApiError && e.message === 'Unknown symbol' && e.status === 404);
});

test('api maps network failures and bad JSON to friendly errors', async () => {
  const down = createApi({ base: '', fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(down.health(), /Unable to reach/);
  const bad = createApi({ base: '', fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } }) });
  await assert.rejects(bad.health(), /unreadable/);
});

test('api cancellation rethrows AbortError', async () => {
  const api = createApi({
    base: '',
    fetchImpl: (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('a'), { name: 'AbortError' })))),
  });
  const c = new AbortController();
  const p = api.health({ signal: c.signal });
  c.abort();
  await assert.rejects(p, (e) => e.name === 'AbortError');
});

test('api times out', async () => {
  const api = createApi({ base: '', fetchImpl: (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('a'), { name: 'AbortError' })))) });
  await assert.rejects(api.health({ timeoutMs: 20 }), /too long/);
});
