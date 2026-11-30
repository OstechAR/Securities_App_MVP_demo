/**
 * Hash routing gives every screen a shareable URL and makes the browser back
 * button work (the app is hosted as static files, so no server routing).
 *
 *   #/                         home
 *   #/search?q=nvidia          search results
 *   #/c/NVDA                   company overview
 *   #/c/NVDA/<section>         news | documents | financials | compare | valuation | research
 *   #/<section>                section without a company (empty state)
 *   #/training?symbol=NVDA     training zone (optional ticket symbol)
 */
export const SECTIONS = Object.freeze(['news', 'documents', 'financials', 'compare', 'valuation', 'research']);
/** Old links keep working. */
const ALIASES = { sources: 'documents' };
const SYMBOL_RE = /^[A-Z0-9.\-^=]{1,15}$/;

export function normalizeSymbol(value) {
  const s = String(value ?? '').trim().toUpperCase();
  return SYMBOL_RE.test(s) ? s : null;
}

export function parseHash(hash) {
  const cleaned = String(hash ?? '').replace(/^#/, '');
  const [pathPart, queryPart = ''] = cleaned.split('?');
  const parts = pathPart.split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  const params = new URLSearchParams(queryPart);

  if (!parts.length) return { view: 'home' };
  if (parts[0] === 'search') return { view: 'search', query: (params.get('q') || '').trim() };
  if (parts[0] === 'c') {
    const symbol = normalizeSymbol(parts[1]);
    if (!symbol) return { view: 'home' };
    const name = ALIASES[parts[2]] || parts[2];
    const section = SECTIONS.includes(name) ? name : 'company';
    return { view: section, symbol };
  }
  if (parts[0] === 'training') {
    const ticket = normalizeSymbol(params.get('symbol'));
    return ticket ? { view: 'training', ticket } : { view: 'training' };
  }
  const top = ALIASES[parts[0]] || parts[0];
  if (SECTIONS.includes(top)) return { view: top };
  return { view: 'home' };
}

export function buildHash(route) {
  const { view, symbol, query } = route;
  if (view === 'training') return route.ticket ? `#/training?symbol=${encodeURIComponent(route.ticket)}` : '#/training';
  if (view === 'search') return `#/search?q=${encodeURIComponent(query || '')}`;
  if (symbol && (view === 'company' || SECTIONS.includes(view))) {
    return `#/c/${encodeURIComponent(symbol)}${view === 'company' ? '' : `/${view}`}`;
  }
  if (SECTIONS.includes(view)) return `#/${view}`;
  return '#/';
}

export function navigate(route, { replace = false } = {}) {
  const hash = buildHash(route);
  if (location.hash === hash) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  if (replace) {
    history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = hash;
  }
}
