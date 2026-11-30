import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, html, raw, safeUrl } from '../assets/js/dom.js';
import { renderMarkdown } from '../assets/js/components/markdown.js';
import { buildHash, normalizeSymbol, parseHash } from '../assets/js/router.js';
import { classifyWidth, isLayoutChange } from '../assets/js/device.js';
import { filingCategory } from '../assets/js/views/sources.js';
import { buildPrompt } from '../assets/js/prompts.js';

test('html escapes interpolations but not nested templates or raw()', () => {
  const name = `<img src=x onerror="alert(1)">`;
  const out = html`<p title="${name}">${name}${html`<b>${'&'}</b>`}${raw('<i>ok</i>')}${['<a>', html`<br>`]}</p>`.toString();
  assert.equal(out, '<p title="&lt;img src=x onerror=&quot;alert(1)&quot;&gt;">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;<b>&amp;</b><i>ok</i>&lt;a&gt;<br></p>');
  assert.equal(escapeHtml(`'\``), '&#39;&#96;');
  assert.equal(html`${null}${undefined}${false}${0}`.toString(), '0');
});

test('safeUrl only allows http(s)', () => {
  assert.equal(safeUrl('https://www.sec.gov/x'), 'https://www.sec.gov/x');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('data:text/html,hi'), null);
  assert.equal(safeUrl(''), null);
});

test('renderMarkdown is safe and supports the common subset', () => {
  const out = renderMarkdown('### Title\n**bold** <script>x</script>\n\n- one\n- two\n\n1. a\n2. b\n\n> quote');
  assert.ok(out.includes('<h4>Title</h4>') || out.includes('<h3>Title</h3>'));
  assert.ok(out.includes('<strong>bold</strong> &lt;script&gt;x&lt;/script&gt;'));
  assert.ok(out.includes('<ul><li>one</li><li>two</li></ul>'));
  assert.ok(out.includes('<ol><li>a</li><li>b</li></ol>'));
  assert.ok(out.includes('<blockquote>quote</blockquote>'));
  assert.ok(!out.includes('<script>'));
});

test('router round-trips routes and rejects bad symbols', () => {
  assert.deepEqual(parseHash(''), { view: 'home' });
  assert.deepEqual(parseHash('#/c/nvda'), { view: 'company', symbol: 'NVDA' });
  assert.deepEqual(parseHash('#/c/BRK.B/compare'), { view: 'compare', symbol: 'BRK.B' });
  assert.deepEqual(parseHash('#/c/AAPL/unknown'), { view: 'company', symbol: 'AAPL' });
  assert.deepEqual(parseHash('#/search?q=coca%20cola'), { view: 'search', query: 'coca cola' });
  assert.deepEqual(parseHash('#/c/<script>'), { view: 'home' });
  assert.deepEqual(parseHash('#/valuation'), { view: 'valuation' });
  assert.equal(buildHash({ view: 'sources', symbol: 'KO' }), '#/c/KO/sources');
  assert.equal(buildHash({ view: 'company', symbol: 'KO' }), '#/c/KO');
  assert.equal(buildHash({ view: 'search', query: 'a&b' }), '#/search?q=a%26b');
  assert.equal(normalizeSymbol(" o'neil "), null);
});

test('device classes match the documented breakpoints', () => {
  assert.equal(classifyWidth(390), 'mobile');
  assert.equal(classifyWidth(767), 'mobile');
  assert.equal(classifyWidth(768), 'tablet');
  assert.equal(classifyWidth(1199), 'tablet');
  assert.equal(classifyWidth(1200), 'desktop');
  const base = { device: 'tablet', landscape: true, touch: true };
  assert.equal(isLayoutChange(base, { ...base }), false);
  assert.equal(isLayoutChange(base, { ...base, landscape: false }), true);
  assert.equal(isLayoutChange(base, { ...base, device: 'desktop' }), true);
});

test('filing categories and prompts', () => {
  assert.equal(filingCategory('10-K/A'), 'annual');
  assert.equal(filingCategory('10-Q'), 'quarterly');
  assert.equal(filingCategory('8-K'), 'current');
  assert.equal(filingCategory('DEF 14A'), 'other');
  assert.equal(buildPrompt('date', { symbol: 'X', range: '1Y', date: '2024-01-01' }).selectedDate, '2024-01-01');
  assert.match(buildPrompt('period', { symbol: 'X', range: '5Y' }).question, /5Y .* X/);
  assert.equal(buildPrompt('nope', {}), null);
});
