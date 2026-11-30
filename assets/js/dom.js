/**
 * Minimal, safe HTML templating. Every interpolated value is escaped unless it
 * is itself produced by `html` or explicitly wrapped with `raw` (reserved for
 * trusted, static markup such as icons).
 */
export class SafeHtml {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"'`]/g, (c) => ESCAPES[c]);
}

export const raw = (markup) => new SafeHtml(String(markup));

function serialize(value) {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(serialize).join('');
  return escapeHtml(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i += 1) out += serialize(values[i]) + strings[i + 1];
  return new SafeHtml(out);
}

/** Only allow http(s) links from API data; anything else (javascript:, data:) is dropped. */
export function safeUrl(value, base = globalThis.location?.href ?? 'https://localhost/') {
  if (!value) return null;
  try {
    const url = new URL(String(value), base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export const byId = (id) => document.getElementById(id);

export function setHtml(el, content) {
  if (el) el.innerHTML = serialize(content);
}
