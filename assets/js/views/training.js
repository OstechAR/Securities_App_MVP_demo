import { html } from '../dom.js';
import { currency, formatDate, formatMarketTime, percent } from '../format.js';
import { icon } from '../icons.js';
import { MAX_PORTFOLIOS, SEASON_DAYS, START_CASH, formatCountdown, roundShares, seasonInfo, valuePortfolio } from '../training.js';
import { metric } from './common.js';

const tone = (v) => (v > 0.005 ? 'up' : v < -0.005 ? 'down' : 'flat');
/** Sub-cent rounding noise must not show as "-$0.00" or "-0.00%". */
const zero = (v) => (Math.abs(v) < 0.005 ? 0 : v);
const signed = (v) => `${zero(v) > 0 ? '+' : zero(v) < 0 ? '-' : ''}${currency(Math.abs(zero(v)))}`;
const pct = (v) => percent(v === null ? null : zero(v));
const shareText = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 4 }));

export function activePortfolio(training) {
  return training.data.portfolios.find((p) => p.id === training.data.activeId) || training.data.portfolios[0];
}

function switcher(training) {
  const { portfolios, activeId } = training.data;
  return html`<div class="portfolio-bar">
    <div class="segmented portfolio-tabs" role="group" aria-label="Portfolios">
      ${portfolios.map((p) => html`<button type="button" class="segment ${p.id === activeId ? 'active' : ''}" aria-pressed="${p.id === activeId}" data-action="training-select" data-id="${p.id}">${p.name}</button>`)}
    </div>
    <div class="portfolio-actions">
      ${portfolios.length < MAX_PORTFOLIOS ? html`<button type="button" class="btn btn-small" data-action="training-new">+ New</button>` : ''}
      <button type="button" class="btn btn-small btn-ghost" data-action="training-rename">Rename</button>
      ${portfolios.length > 1 ? html`<button type="button" class="btn btn-small btn-ghost" data-action="training-delete">${training.confirm === 'delete' ? 'Confirm delete' : 'Delete'}</button>` : ''}
      <button type="button" class="btn btn-small btn-ghost" data-action="training-reset">${training.confirm === 'reset' ? 'Confirm reset' : 'Reset'}</button>
    </div>
    ${training.renaming
      ? html`<form class="rename-form" data-form="training-rename">
          <label class="visually-hidden" for="renameInput">Portfolio name</label>
          <input id="renameInput" name="name" maxlength="40" value="${activePortfolio(training).name}" data-autofocus autocomplete="off" />
          <button type="submit" class="btn btn-small btn-gold">Save</button>
          <button type="button" class="btn btn-small btn-ghost" data-action="training-rename">Cancel</button>
        </form>`
      : ''}
  </div>`;
}

function summary(v, training) {
  const bench = training.benchmarkPct;
  return html`<div class="metric-grid metric-grid-4 training-summary">
    ${metric({ label: 'Portfolio value', value: currency(v.total), note: `Started at ${currency(START_CASH, 0)}` })}
    ${metric({ label: 'Season return', value: pct(v.plPct), tone: tone(v.pl), note: signed(v.pl) })}
    ${metric({ label: 'Cash available', value: currency(v.cash), note: `${((v.cash / (v.total || 1)) * 100).toFixed(0)}% of portfolio` })}
    ${Number.isFinite(bench)
      ? metric({ label: 'vs S&P 500 (SPY)', value: pct(v.plPct - bench), tone: tone(v.plPct - bench), note: `Index ${pct(bench)} this season` })
      : metric({ label: 'Invested', value: currency(v.invested), note: `${v.positions.length} ${v.positions.length === 1 ? 'holding' : 'holdings'}` })}
  </div>`;
}

function chartCard() {
  return html`<section class="card chart-card" aria-labelledby="trainChartTitle">
    <div class="card-head"><div><p class="eyebrow">This season</p><h2 class="card-title" id="trainChartTitle">Portfolio value</h2></div>
      <div class="legend" id="trainLegend"></div></div>
    <div id="trainingChart" class="chart-box chart-training"></div>
  </section>`;
}

/** Order estimate, re-rendered in place while typing. */
export function ticketEstimate(training) {
  const t = training.ticket;
  const p = activePortfolio(training);
  const held = p.positions[t.symbol]?.shares || 0;
  if (!t.symbol) return html`<p class="muted small">Search for a company to see its latest price.</p>`;
  if (t.status === 'loading') return html`<p class="muted small" role="status"><span class="spinner spinner-small" aria-hidden="true"></span> Getting the latest price for ${t.symbol}…</p>`;
  if (t.status === 'error') return html`<p class="ticket-error" role="alert">${t.error || 'No price available.'} <button type="button" class="btn btn-small" data-action="training-refresh-quote">Retry</button></p>`;
  const qty = Number(t.qty);
  const shares = !Number.isFinite(qty) || qty <= 0 ? 0 : t.mode === 'dollars' ? roundShares(qty / t.price) : roundShares(qty);
  const amount = shares * t.price;
  const after = t.side === 'buy' ? p.cash - amount : p.cash + amount;
  const problem = t.side === 'buy' ? (amount > p.cash + 0.005 ? 'Exceeds available cash' : null) : shares > held + 1e-6 ? `You hold ${shareText(roundShares(held))} shares` : null;
  return html`<dl class="ticket-lines">
      <div><dt>Latest price</dt><dd>${currency(t.price)}${t.asOf ? html` <span class="muted small">· ${formatMarketTime(t.asOf)}</span>` : ''}</dd></div>
      <div><dt>${t.side === 'buy' ? 'Shares to buy' : 'Shares to sell'}</dt><dd>${shareText(shares)}</dd></div>
      <div><dt>Estimated ${t.side === 'buy' ? 'cost' : 'proceeds'}</dt><dd>${currency(amount)}</dd></div>
      <div><dt>Cash after</dt><dd class="${after < -0.005 ? 'tone-down' : ''}">${currency(after)}</dd></div>
      ${held ? html`<div><dt>Currently held</dt><dd>${shareText(roundShares(held))} shares</dd></div>` : ''}
    </dl>
    ${problem ? html`<p class="ticket-error" role="alert">${problem}</p>` : ''}`;
}

function ticket(training) {
  const t = training.ticket;
  const p = activePortfolio(training);
  const held = p.positions[t.symbol]?.shares || 0;
  const quick = t.side === 'buy' ? [10, 25, 50, 100] : [25, 50, 100];
  return html`<section class="card ticket" aria-labelledby="ticketTitle">
    <div class="card-head"><div><p class="eyebrow">Trade ticket</p><h2 class="card-title" id="ticketTitle">Place a practice order</h2></div></div>
    <form data-form="trade" novalidate>
      <label class="field-label" for="ticketSymbol">Company</label>
      <div class="combobox ticket-search" data-typeahead="ticket">
        ${icon('search', { size: 16 })}
        <input id="ticketSymbol" type="search" value="${t.symbol ? `${t.symbol}${t.name && t.name !== t.symbol ? ` — ${t.name}` : ''}` : ''}" placeholder="Search ticker or name" autocomplete="off" spellcheck="false"
          role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="ticketSymbol-list" />
        <ul class="typeahead-list" id="ticketSymbol-list" role="listbox" hidden></ul>
      </div>

      <div class="ticket-row">
        <div class="segmented side-toggle" role="group" aria-label="Order side">
          <button type="button" class="segment ${t.side === 'buy' ? 'active buy' : ''}" aria-pressed="${t.side === 'buy'}" data-action="training-side" data-side="buy">Buy</button>
          <button type="button" class="segment ${t.side === 'sell' ? 'active sell' : ''}" aria-pressed="${t.side === 'sell'}" data-action="training-side" data-side="sell" ${held ? '' : 'disabled'}>Sell</button>
        </div>
        <div class="segmented" role="group" aria-label="Order amount type">
          <button type="button" class="segment ${t.mode === 'shares' ? 'active' : ''}" aria-pressed="${t.mode === 'shares'}" data-action="training-mode" data-mode="shares">Shares</button>
          <button type="button" class="segment ${t.mode === 'dollars' ? 'active' : ''}" aria-pressed="${t.mode === 'dollars'}" data-action="training-mode" data-mode="dollars">Dollars</button>
        </div>
      </div>

      <label class="field-label" for="ticketQty">${t.mode === 'dollars' ? 'Amount (USD)' : 'Number of shares'}</label>
      <input id="ticketQty" class="field" name="qty" type="text" inputmode="decimal" value="${t.qty}" placeholder="${t.mode === 'dollars' ? '5,000' : '10'}" autocomplete="off" data-input="ticket-qty" />
      <div class="chip-row quick-row" role="group" aria-label="Quick amounts">
        ${quick.map((q) => html`<button type="button" class="chip" data-action="training-quick" data-pct="${q}" ${t.status === 'ready' ? '' : 'disabled'}>${q === 100 ? (t.side === 'buy' ? 'Max' : 'All') : `${q}%`}</button>`)}
        <span class="muted small">${t.side === 'buy' ? 'of cash' : 'of holding'}</span>
      </div>

      <div id="ticketEstimate" class="ticket-estimate" aria-live="polite">${ticketEstimate(training)}</div>
      <button type="submit" class="btn btn-block ${t.side === 'buy' ? 'btn-gold' : 'btn-sell'}" id="ticketSubmit">${t.side === 'buy' ? 'Buy' : 'Sell'}${t.symbol ? ` ${t.symbol}` : ''}</button>
      <p class="muted small ticket-note">Orders fill instantly at the latest available price. When the market is closed that is the last close.</p>
    </form>
  </section>`;
}

function holdings(v, device) {
  const head = html`<div class="card-head"><div><p class="eyebrow">Positions</p><h2 class="card-title" id="holdingsTitle">Holdings</h2></div>
    <button type="button" class="btn btn-small btn-ghost" data-action="training-refresh">${icon('refresh', { size: 14 })} Refresh prices</button></div>`;
  if (!v.positions.length) {
    return html`<section class="card" aria-labelledby="holdingsTitle">${head}
      <div class="empty-inline">${icon('compare', { size: 22 })}<p><strong>No holdings yet.</strong> Use the trade ticket to buy your first company with virtual cash. Try spreading across a few sectors and see how the mix performs.</p></div></section>`;
  }
  const allocation = html`<div class="alloc" role="img" aria-label="Allocation by holding">
    ${v.positions.map((p, i) => html`<span class="alloc-seg alloc-${i % 6}" style="width:${p.weight.toFixed(2)}%" title="${p.symbol} ${p.weight.toFixed(1)}%"></span>`)}
    <span class="alloc-seg alloc-cash" style="width:${((v.cash / v.total) * 100).toFixed(2)}%" title="Cash"></span>
  </div>
  <div class="legend alloc-legend">${v.positions.map((p, i) => html`<span><i class="legend-dot alloc-${i % 6}"></i>${p.symbol} ${p.weight.toFixed(0)}%</span>`)}<span><i class="legend-dot alloc-cash"></i>Cash ${((v.cash / v.total) * 100).toFixed(0)}%</span></div>`;

  const actions = (p) => html`<span class="row-actions">
    <button type="button" class="btn btn-small" data-action="training-prefill" data-symbol="${p.symbol}" data-name="${p.name}" data-side="buy">Buy</button>
    <button type="button" class="btn btn-small btn-ghost" data-action="training-prefill" data-symbol="${p.symbol}" data-name="${p.name}" data-side="sell">Sell</button>
  </span>`;

  if (device === 'mobile') {
    return html`<section class="card" aria-labelledby="holdingsTitle">${head}${allocation}
      <ul class="holding-list" role="list">${v.positions.map(
        (p) => html`<li class="holding">
          <div class="holding-top"><a class="holding-symbol" href="#/c/${p.symbol}">${p.symbol}</a><span class="holding-value">${currency(p.value)}</span></div>
          <div class="holding-sub"><span class="muted small">${shareText(roundShares(p.shares))} sh · avg ${currency(p.avgCost)} · now ${currency(p.price)}</span><span class="tone-text tone-${tone(p.pl)}">${signed(p.pl)} (${pct(p.plPct)})</span></div>
          ${actions(p)}
        </li>`,
      )}</ul></section>`;
  }
  return html`<section class="card" aria-labelledby="holdingsTitle">${head}${allocation}
    <div class="table-wrap"><table class="data-table holdings-table">
      <thead><tr><th scope="col">Company</th><th scope="col" class="num">Shares</th><th scope="col" class="num">Avg cost</th><th scope="col" class="num">Price</th><th scope="col" class="num">Value</th><th scope="col" class="num">Gain / loss</th><th scope="col" class="num">Weight</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
      <tbody>${v.positions.map(
        (p) => html`<tr>
          <th scope="row"><a class="holding-symbol" href="#/c/${p.symbol}">${p.symbol}</a><span class="muted small holding-name">${p.name !== p.symbol ? p.name : ''}</span></th>
          <td class="num">${shareText(roundShares(p.shares))}</td><td class="num">${currency(p.avgCost)}</td><td class="num">${currency(p.price)}</td><td class="num">${currency(p.value)}</td>
          <td class="num"><span class="tone-text tone-${tone(p.pl)}">${signed(p.pl)}<br /><span class="small">${pct(p.plPct)}</span></span></td>
          <td class="num">${p.weight.toFixed(1)}%</td><td>${actions(p)}</td>
        </tr>`,
      )}</tbody>
    </table></div></section>`;
}

function activity(portfolio) {
  const trades = portfolio.trades.slice(0, 12);
  return html`<section class="card" aria-labelledby="activityTitle">
    <div class="card-head"><div><p class="eyebrow">Order history</p><h2 class="card-title" id="activityTitle">Activity</h2></div>${portfolio.trades.length ? html`<span class="tag">${portfolio.trades.length}</span>` : ''}</div>
    ${trades.length
      ? html`<ul class="compact-list trade-list" role="list">${trades.map(
          (t) => html`<li><span class="tag-pill ${t.side === 'buy' ? 'tag-deals' : 'tag-alerts'}">${t.side === 'buy' ? 'Buy' : 'Sell'}</span>
            <span class="compact-list-text"><strong>${shareText(t.shares)} ${t.symbol}</strong> at ${currency(t.price)}</span>
            <span class="muted small nowrap">${currency(t.amount)} · ${formatDate(new Date(t.time).toISOString(), { time: true })} UTC</span></li>`,
        )}</ul>`
      : html`<p class="muted small">Orders you place this season appear here.</p>`}
  </section>`;
}

function rules(season) {
  return html`<section class="card" aria-labelledby="rulesTitle">
    <div class="card-head"><div><p class="eyebrow">How it works</p><h2 class="card-title" id="rulesTitle">Training rules</h2></div></div>
    <ul class="rule-list">
      <li>Every portfolio starts each season with <strong>${currency(START_CASH, 0)}</strong> of virtual cash. No real money is involved.</li>
      <li>Orders fill at the <strong>latest real market price</strong>. Fractional shares are allowed; there are no fees or short selling.</li>
      <li>Seasons last <strong>${SEASON_DAYS} days</strong>. This one ends ${formatDate(new Date(season.end).toISOString().slice(0, 10))} (Monday 00:00 UTC), then all portfolios reset and your result moves to Past seasons.</li>
      <li>You can run up to ${MAX_PORTFOLIOS} portfolios side by side to compare strategies.</li>
      <li>Portfolios are saved in this browser only. Two weeks is short: results mostly show market noise, not skill.</li>
    </ul>
  </section>`;
}

function archive(training) {
  const items = training.data.archive;
  if (!items.length) return '';
  return html`<section class="card" aria-labelledby="archiveTitle">
    <div class="card-head"><div><p class="eyebrow">Record</p><h2 class="card-title" id="archiveTitle">Past seasons</h2></div></div>
    <ul class="compact-list" role="list">${items.map(
      (a) => html`<li><span class="form-pill">S${a.season}</span><span class="compact-list-text">${a.name}<br /><span class="muted small">${a.trades} ${a.trades === 1 ? 'trade' : 'trades'} · ended at ${currency(a.finalValue)}</span></span><span class="tone-text tone-${tone(a.returnPct)}">${pct(a.returnPct)}</span></li>`,
    )}</ul>
  </section>`;
}

/**
 * mobile  – summary, ticket, chart, holdings as cards, activity
 * tablet  – chart + holdings beside a sticky trade ticket
 * desktop – wide workspace (chart, holdings table, activity) with ticket, rules and record in the side column
 */
export function trainingView(state) {
  const training = state.training;
  const device = state.device.device;
  const season = seasonInfo();
  const portfolio = activePortfolio(training);
  const v = valuePortfolio(portfolio, training.prices);
  const head = html`<header class="page-header training-header">
    <div class="page-header-text">
      <p class="eyebrow">Training zone · Season ${season.number}${state.demo ? ' · Demo data' : ''}</p>
      <h1 class="page-title" tabindex="-1">Practice portfolios</h1>
      <p class="page-subtitle">Build a dummy portfolio with ${currency(START_CASH, 0)} of virtual cash and see how it would perform at real market prices.</p>
    </div>
    <div class="season-chip" title="All portfolios reset when the season ends">
      ${icon('clock', { size: 16 })}<span><strong id="seasonCountdown">${formatCountdown(season.msLeft)}</strong> until reset</span>
      <span class="season-bar" aria-hidden="true"><span style="width:${(100 - (season.msLeft / (SEASON_DAYS * 86_400_000)) * 100).toFixed(1)}%"></span></span>
    </div>
  </header>`;
  const top = html`${head}${switcher(training)}${summary(v, training)}`;
  if (device === 'mobile') {
    return html`${top}<div class="layout layout-stack section">${ticket(training)}${chartCard()}${holdings(v, device)}${activity(portfolio)}${archive(training)}${rules(season)}</div>`;
  }
  if (device === 'tablet') {
    return html`${top}<div class="layout layout-split no-sticky section"><div class="layout-main">${chartCard()}${holdings(v, device)}${activity(portfolio)}</div><aside class="layout-side">${ticket(training)}${archive(training)}${rules(season)}</aside></div>`;
  }
  return html`${top}<div class="layout layout-split layout-desktop no-sticky section"><div class="layout-main">${chartCard()}${holdings(v, device)}${activity(portfolio)}</div><aside class="layout-side">${ticket(training)}${archive(training)}${rules(season)}</aside></div>`;
}
