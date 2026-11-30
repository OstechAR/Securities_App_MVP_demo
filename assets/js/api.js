import { REQUEST_TIMEOUT_MS } from './config.js';

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export const isAbort = (error) => error?.name === 'AbortError';

/**
 * Thin client for the Aperture research API.
 * - Per-request timeout
 * - Caller cancellation via `signal` (rethrown as AbortError so callers can ignore it)
 * - Normalized, user-presentable error messages
 */
export function createApi({ base, fetchImpl = globalThis.fetch.bind(globalThis) }) {
  async function request(path, { method = 'GET', body, signal, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const forwardAbort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener('abort', forwardAbort, { once: true });

    try {
      const response = await fetchImpl(base + path, {
        method,
        // Only send a JSON content type with a body; plain GETs then avoid a CORS preflight.
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (!response.ok) throw new ApiError(data?.error || `Request failed (${response.status})`, response.status);
      if (data === null || typeof data !== 'object') throw new ApiError('The research API returned an unreadable response.', response.status);
      return data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (signal?.aborted && !timedOut) {
        const abort = new Error('Request cancelled');
        abort.name = 'AbortError';
        throw abort;
      }
      if (timedOut) throw new ApiError('The research API took too long to respond. Please try again.');
      throw new ApiError('Unable to reach the research API. Check your connection and try again.');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', forwardAbort);
    }
  }

  const q = encodeURIComponent;
  return {
    health: (opts) => request('/api/health', opts),
    search: (query, opts) => request(`/api/search?q=${q(query)}`, opts),
    company: (symbol, opts) => request(`/api/company?symbol=${q(symbol)}`, opts),
    history: (symbol, range, opts) => request(`/api/market-history?symbol=${q(symbol)}&range=${q(range)}`, opts),
    /** Optional endpoint; only called when /api/health reports `news: true`. */
    news: (symbol, opts) => request(`/api/news?symbol=${q(symbol)}`, opts),
  };
}
