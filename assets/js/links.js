/**
 * Outbound research links for a company. All URLs are built from the ticker,
 * name and CIK with proper encoding; they open in a new tab.
 */
const enc = encodeURIComponent;

export function cikNumber(cik) {
  const n = String(cik ?? '').replace(/\D/g, '');
  return n ? String(Number(n)) : null;
}

export function newsLinks(symbol, name) {
  const q = `"${name || symbol}" ${symbol}`;
  return [
    { label: 'Google News', note: 'Latest coverage across outlets', url: `https://news.google.com/search?q=${enc(q)}` },
    { label: 'Yahoo Finance', note: 'Market news & press releases', url: `https://finance.yahoo.com/quote/${enc(symbol)}/news/` },
    { label: 'Reuters', note: 'Search Reuters reporting', url: `https://www.reuters.com/site-search/?query=${enc(name || symbol)}` },
    { label: 'MarketWatch', note: 'Quote page and headlines', url: `https://www.marketwatch.com/investing/stock/${enc(symbol.toLowerCase())}` },
    { label: 'Nasdaq', note: 'Press releases & earnings dates', url: `https://www.nasdaq.com/market-activity/stocks/${enc(symbol.toLowerCase())}/press-releases` },
    { label: 'Investor relations', note: "Find the company's IR site", url: `https://duckduckgo.com/?q=${enc(`${name || symbol} investor relations`)}` },
  ];
}

export function researchLinks(symbol, name, cik) {
  const c = cikNumber(cik);
  const edgar = c ? `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${c}&owner=include&count=40` : `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${enc(symbol)}&owner=include&count=40`;
  return [
    { label: 'EDGAR filing history', note: 'Every SEC filing for this registrant', url: edgar },
    { label: 'EDGAR full-text search', note: 'Search inside filings (e.g. "guidance")', url: c ? `https://www.sec.gov/edgar/search/#/ciks=${c.padStart(10, '0')}` : `https://www.sec.gov/edgar/search/#/q=${enc(symbol)}` },
    { label: 'Insider transactions', note: 'Forms 3, 4 and 5 by officers and directors', url: c ? `https://www.sec.gov/cgi-bin/own-disp?action=getissuer&CIK=${c}` : edgar },
    { label: 'Earnings calendar', note: 'Upcoming and past report dates', url: `https://www.nasdaq.com/market-activity/stocks/${enc(symbol.toLowerCase())}/earnings` },
    { label: 'Analyst & holder data', note: 'Yahoo Finance holders and analysis', url: `https://finance.yahoo.com/quote/${enc(symbol)}/holders/` },
  ];
}
