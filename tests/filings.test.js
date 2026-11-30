import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeFiling, filingCategory, filingIndexUrl, filingsNear, fiscalPeriod, fiscalYearEndMonth, isEarningsRelease, latestOf, parseItems, reportsByPeriod } from '../assets/js/filings.js';
import { cikNumber, newsLinks, researchLinks } from '../assets/js/links.js';

test('filingCategory groups forms', () => {
  assert.equal(filingCategory('10-K/A'), 'annual');
  assert.equal(filingCategory('20-F'), 'annual');
  assert.equal(filingCategory('10-Q'), 'quarterly');
  assert.equal(filingCategory('8-K'), 'current');
  assert.equal(filingCategory('DEF 14A'), 'proxy');
  assert.equal(filingCategory('4'), 'ownership');
  assert.equal(filingCategory('SC 13G/A'), 'ownership');
  assert.equal(filingCategory('S-8'), 'other');
});

test('8-K items become readable headlines and tags', () => {
  assert.deepEqual(parseItems('2.02,9.01'), ['2.02', '9.01']);
  assert.deepEqual(parseItems(['5.02']), ['5.02']);
  assert.deepEqual(parseItems(null), []);
  const earnings = describeFiling({ form: '8-K', items: '2.02,9.01' });
  assert.equal(earnings.tag, 'earnings');
  assert.match(earnings.title, /earnings release/);
  const multi = describeFiling({ form: '8-K', items: '7.01,5.02' });
  assert.equal(multi.tag, 'leadership');
  assert.equal(multi.extra.length, 1);
  assert.equal(describeFiling({ form: '10-K' }).title, 'Annual report');
  assert.equal(describeFiling({ form: '10-K' }).tag, 'reports');
  assert.equal(describeFiling({ form: 'XYZ', description: 'Something' }).title, 'Something');
  assert.equal(isEarningsRelease({ form: '8-K', items: '2.02' }), true);
  assert.equal(isEarningsRelease({ form: '10-Q', items: '2.02' }), false);
});

test('filing index URL is derived only from EDGAR archive links', () => {
  assert.equal(filingIndexUrl({ url: 'https://www.sec.gov/Archives/edgar/data/1045810/000104581024000123/nvda-20240128.htm' }), 'https://www.sec.gov/Archives/edgar/data/1045810/000104581024000123/');
  assert.equal(filingIndexUrl({ url: 'https://example.com/x' }), null);
  assert.equal(filingIndexUrl({}), null);
});

test('filingsNear and latestOf', () => {
  const filings = [
    { form: '8-K', filingDate: '2024-02-21' },
    { form: '10-K', filingDate: '2024-02-28' },
    { form: '10-Q', filingDate: '2023-11-20' },
  ];
  assert.deepEqual(filingsNear(filings, '2024-02-22', 7).map((f) => f.form), ['8-K', '10-K']);
  assert.deepEqual(filingsNear(filings, 'bad'), []);
  assert.equal(latestOf(filings, (f) => f.form !== '10-K').form, '8-K');
});

test('fiscal periods follow the fiscal year end', () => {
  // NVIDIA-style year ending late January (52/53-week years end early Feb sometimes).
  assert.deepEqual(fiscalPeriod('2024-01-28', 1), { fy: 2024, quarter: 4 });
  assert.deepEqual(fiscalPeriod('2024-04-28', 1), { fy: 2025, quarter: 1 });
  assert.deepEqual(fiscalPeriod('2024-10-27', 1), { fy: 2025, quarter: 3 });
  // Apple-style September year end, period ending on the 1st days of a month.
  assert.deepEqual(fiscalPeriod('2023-09-30', 9), { fy: 2023, quarter: 4 });
  assert.deepEqual(fiscalPeriod('2023-12-30', 9), { fy: 2024, quarter: 1 });
  assert.deepEqual(fiscalPeriod('2024-03-30', 9), { fy: 2024, quarter: 2 });
  // Calendar year.
  assert.deepEqual(fiscalPeriod('2024-06-30', 12), { fy: 2024, quarter: 2 });
  assert.equal(fiscalPeriod('2024-06-30', null), null);
  assert.equal(fiscalYearEndMonth({ fiscalYearEnd: '0930' }, []), 9);
  assert.equal(fiscalYearEndMonth({}, [{ form: '10-K', filingDate: '2024-03-01', reportDate: '2024-01-28' }]), 1);
});

test('reportsByPeriod arranges reports and earnings releases', () => {
  const filings = [
    { form: '10-Q', reportDate: '2024-03-31', filingDate: '2024-05-02', url: 'q1' },
    { form: '8-K', items: '2.02,9.01', filingDate: '2024-04-25', url: 'r1' },
    { form: '10-K', reportDate: '2023-12-31', filingDate: '2024-02-20', url: 'k23' },
    { form: '8-K', items: '2.02', filingDate: '2024-01-30', url: 'r4' },
    { form: '10-Q', reportDate: '2023-09-30', filingDate: '2023-11-01', url: 'q3' },
  ];
  const { fyeMonth, years } = reportsByPeriod(filings, { fiscalYearEnd: '1231' });
  assert.equal(fyeMonth, 12);
  assert.deepEqual(years.map((y) => y.fy), [2024, 2023]);
  assert.equal(years[0].quarters[1].report.url, 'q1');
  assert.equal(years[0].quarters[1].release.url, 'r1');
  assert.equal(years[1].quarters[4].report.url, 'k23');
  assert.equal(years[1].quarters[4].release.url, 'r4');
  assert.equal(years[1].quarters[3].report.url, 'q3');
  assert.deepEqual(reportsByPeriod([{ form: '8-K', filingDate: '2024-01-01' }], {}).years, []);
});

test('outbound links are encoded', () => {
  assert.equal(cikNumber('0001045810'), '1045810');
  assert.equal(cikNumber(''), null);
  const news = newsLinks('BRK.B', 'Berkshire & Co');
  assert.ok(news.every((l) => l.url.startsWith('https://')));
  assert.ok(news[0].url.includes('Berkshire%20%26%20Co'));
  const research = researchLinks('KO', 'Coca-Cola', '0000021344');
  assert.ok(research[0].url.includes('CIK=21344'));
});
