/** Pure formatting helpers. All return '—' for missing / non-finite input. */
export const DASH = '—';

export function isFiniteNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return false;
  return Number.isFinite(Number(value));
}

const SCALES = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
];

function scaled(abs, digits) {
  for (const [divisor, suffix] of SCALES) {
    if (abs >= divisor) return `${(abs / divisor).toFixed(digits)}${suffix}`;
  }
  return abs.toFixed(abs >= 100 ? 0 : digits);
}

export function compactCurrency(value, digits = 2) {
  if (!isFiniteNumber(value)) return DASH;
  const n = Number(value);
  return `${n < 0 ? '-' : ''}$${scaled(Math.abs(n), digits)}`;
}

export function compactNumber(value, digits = 2) {
  if (!isFiniteNumber(value)) return DASH;
  const n = Number(value);
  return `${n < 0 ? '-' : ''}${scaled(Math.abs(n), digits)}`;
}

export function currency(value, digits = 2) {
  if (!isFiniteNumber(value)) return DASH;
  const n = Number(value);
  const body = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${n < 0 ? '-' : ''}$${body}`;
}

/** `value` is already in percent units (12.3 => "12.30%"). */
export function percent(value, { signed = true, digits = 2 } = {}) {
  if (!isFiniteNumber(value)) return DASH;
  const n = Number(value);
  const sign = signed && n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}%`;
}

/** `value` is a fraction (0.123 => "12.30%"). */
export function fractionPercent(value, opts = {}) {
  return isFiniteNumber(value) ? percent(Number(value) * 100, { signed: false, ...opts }) : DASH;
}

export function multiple(value, digits = 2) {
  if (!isFiniteNumber(value)) return DASH;
  return `${Number(value).toFixed(digits)}×`;
}

export function percentChange(from, to) {
  if (!isFiniteNumber(from) || !isFiniteNumber(to) || Number(from) === 0) return null;
  return (Number(to) / Number(from) - 1) * 100;
}

/** Direction class for styling numbers. */
export function direction(value) {
  if (!isFiniteNumber(value) || Number(value) === 0) return 'flat';
  return Number(value) > 0 ? 'up' : 'down';
}

/**
 * Parse API dates. Date-only strings and zone-less timestamps are treated as
 * UTC so that charts and labels are stable regardless of the viewer's zone.
 */
export function toTime(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  const s = String(value ?? '').trim();
  if (!s) return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(`${s}T00:00:00Z`);
  const iso = s.replace(' ', 'T');
  return Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`);
}

export function hasTime(value) {
  return /\d{2}:\d{2}/.test(String(value ?? ''));
}

const dateFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const monthYearFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false });
const monthDayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const yearFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric' });

export function formatDate(value, { time = 'auto' } = {}) {
  const t = toTime(value);
  if (!Number.isFinite(t)) return DASH;
  const withTime = time === true || (time === 'auto' && hasTime(value));
  return (withTime ? dateTimeFmt : dateFmt).format(t);
}

/** Intraday bars are stamped in the exchange's local time (US Eastern). */
export function formatMarketTime(value, opts) {
  const text = formatDate(value, opts);
  return hasTime(value) && text !== DASH ? `${text} ET` : text;
}

/** Axis tick labels sized to the span being displayed. */
export function formatAxisDate(value, spanMs) {
  const t = toTime(value);
  if (!Number.isFinite(t)) return '';
  const day = 86_400_000;
  if (spanMs <= 1.5 * day) return timeFmt.format(t);
  if (spanMs <= 120 * day) return monthDayFmt.format(t);
  if (spanMs <= 4 * 365 * day) return monthYearFmt.format(t);
  return yearFmt.format(t);
}

/** ISO yyyy-mm-dd for API payloads. */
export function isoDate(value) {
  const t = toTime(value);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}
