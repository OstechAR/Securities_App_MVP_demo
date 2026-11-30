import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compactCurrency, compactNumber, currency, formatAxisDate, formatDate, fractionPercent, isFiniteNumber, isoDate, multiple, percent, percentChange, toTime } from '../assets/js/format.js';

test('isFiniteNumber rejects blanks, booleans and NaN', () => {
  for (const v of [null, undefined, '', true, false, NaN, Infinity, 'abc']) assert.equal(isFiniteNumber(v), false, String(v));
  for (const v of [0, '12.5', -3]) assert.equal(isFiniteNumber(v), true, String(v));
});

test('compactCurrency scales and keeps the sign in front of the symbol', () => {
  assert.equal(compactCurrency(3.2e12), '$3.20T');
  assert.equal(compactCurrency(-1.5e9), '-$1.50B');
  assert.equal(compactCurrency(12_345), '$12.35K');
  assert.equal(compactCurrency(42), '$42.00');
  assert.equal(compactCurrency(null), '—');
  assert.equal(compactCurrency(''), '—');
});

test('compactNumber / currency / multiple / percent', () => {
  assert.equal(compactNumber(2.45e9), '2.45B');
  assert.equal(currency(1234.5), '$1,234.50');
  assert.equal(currency(-2, 2), '-$2.00');
  assert.equal(multiple(12.345), '12.35×');
  assert.equal(percent(1.234), '+1.23%');
  assert.equal(percent(-1.234), '-1.23%');
  assert.equal(percent(0), '0.00%');
  assert.equal(fractionPercent(0.0123), '1.23%');
  assert.equal(fractionPercent(undefined), '—');
});

test('percentChange guards zero and missing values', () => {
  assert.equal(percentChange(100, 110).toFixed(6), '10.000000');
  assert.equal(percentChange(0, 10), null);
  assert.equal(percentChange(null, 10), null);
});

test('toTime treats date-only and zone-less timestamps as UTC', () => {
  assert.equal(toTime('2024-01-05'), Date.UTC(2024, 0, 5));
  assert.equal(toTime('2024-01-05 15:30:00'), Date.UTC(2024, 0, 5, 15, 30));
  assert.equal(toTime('2024-01-05T15:30:00-05:00'), Date.UTC(2024, 0, 5, 20, 30));
  assert.ok(Number.isNaN(toTime('')));
});

test('date formatting is stable and span-aware', () => {
  assert.equal(formatDate('2024-01-05'), 'Jan 5, 2024');
  assert.match(formatDate('2024-01-05 15:30:00'), /Jan 5.*15:30/);
  assert.equal(formatDate('nope'), '—');
  assert.equal(formatAxisDate('2024-01-05 15:30:00', 3600_000), '15:30');
  assert.equal(formatAxisDate('2024-01-05', 30 * 86_400_000), 'Jan 5');
  assert.equal(formatAxisDate('2024-01-05', 10 * 365 * 86_400_000), '2024');
  assert.equal(isoDate('2024-01-05 15:30:00'), '2024-01-05');
});
