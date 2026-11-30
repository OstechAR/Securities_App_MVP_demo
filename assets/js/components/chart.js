/**
 * Responsive SVG line chart.
 *
 * Unlike the previous fixed 390×220 viewBox (which letterboxed on tablet and
 * desktop), the chart measures its container and draws in real pixels, so
 * typography and stroke widths stay crisp at every size. It redraws on
 * resize via ResizeObserver.
 *
 * Interaction model
 *  - mouse / trackpad: hover scrubs through time
 *  - touch / pen:      press-and-drag scrubs horizontally; vertical swipes still scroll the page
 *  - keyboard:         the plot is a slider (←/→, PageUp/PageDown, Home/End)
 */
import { escapeHtml } from '../dom.js';
import { niceTicks } from '../series.js';

let uid = 0;
const SVG_NS = 'http://www.w3.org/2000/svg';

export function createLineChart(container, initial) {
  const id = `chart${(uid += 1)}`;
  let opts = { xMode: 'index', yTicks: 5, ...initial };
  let geom = null;
  let selected = clampIndex(opts.selectedIndex ?? opts.rows.length - 1);
  let dragging = false;
  let frame = 0;

  container.classList.add('chart-surface');
  container.innerHTML = '';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'chart-svg');
  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip';
  tooltip.setAttribute('aria-hidden', 'true');
  container.append(svg, tooltip);

  container.tabIndex = 0;
  container.setAttribute('role', 'slider');
  container.setAttribute('aria-label', opts.ariaLabel || 'Chart');
  container.setAttribute('aria-valuemin', '0');

  function clampIndex(i) {
    const n = opts?.rows?.length ?? 0;
    if (!n) return 0;
    return Math.min(n - 1, Math.max(0, Number.isFinite(i) ? Math.round(i) : n - 1));
  }

  function measure() {
    const rect = container.getBoundingClientRect();
    return { width: Math.max(160, Math.round(rect.width)), height: Math.max(140, Math.round(rect.height)) };
  }

  function draw() {
    const { rows, lines } = opts;
    const { width, height } = measure();
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    if (!rows?.length) {
      svg.innerHTML = '';
      geom = null;
      return;
    }

    const values = [];
    for (const r of rows) for (const l of lines) if (Number.isFinite(r[l.key])) values.push(r[l.key]);
    if (Number.isFinite(opts.reference)) values.push(opts.reference);
    let min = Math.min(...values);
    let max = Math.max(...values);
    const pad = (max - min || Math.abs(max) || 1) * 0.08;
    min -= pad;
    max += pad;
    if (opts.zeroBased && min > 0) min = 0;

    const compact = width < 420;
    const ticks = niceTicks(min, max, compact ? 4 : opts.yTicks).filter((v) => v >= min && v <= max);
    const yLabels = ticks.map((v) => opts.yFormat(v));
    const labelWidth = Math.max(...yLabels.map((s) => s.length), 3) * 6.6 + 12;
    const m = { top: 14, right: labelWidth, bottom: 26, left: compact ? 6 : 10 };
    const plotW = width - m.left - m.right;
    const plotH = height - m.top - m.bottom;

    const n = rows.length;
    const t0 = rows[0].t;
    const t1 = rows[n - 1].t;
    const xs =
      opts.xMode === 'time'
        ? rows.map((r) => m.left + (n === 1 ? plotW / 2 : ((r.t - t0) / (t1 - t0 || 1)) * plotW))
        : rows.map((_, i) => m.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW));
    const y = (v) => m.top + (1 - (v - min) / (max - min || 1)) * plotH;

    const parts = [];
    parts.push('<defs>');
    for (const l of lines) {
      if (!l.area) continue;
      parts.push(
        `<linearGradient id="${id}-${l.key}" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="${l.color}" stop-opacity=".24"/><stop offset="100%" stop-color="${l.color}" stop-opacity="0"/></linearGradient>`,
      );
    }
    parts.push('</defs>');

    // grid + y axis labels
    ticks.forEach((v, i) => {
      const yy = y(v).toFixed(1);
      parts.push(`<line class="chart-grid" x1="${m.left}" x2="${m.left + plotW}" y1="${yy}" y2="${yy}"/>`);
      parts.push(`<text class="chart-axis" x="${width - 6}" y="${yy}" dy="0.32em" text-anchor="end">${escapeHtml(yLabels[i])}</text>`);
    });

    // x axis labels
    const span = t1 - t0;
    const count = Math.max(2, Math.floor(plotW / (compact ? 78 : 104)));
    const seen = new Set();
    for (let k = 0; k < count; k += 1) {
      const frac = count === 1 ? 0 : k / (count - 1);
      let i;
      if (opts.xMode === 'time') {
        const target = t0 + frac * span;
        i = nearestIndexByValue(rows.map((r) => r.t), target);
      } else {
        i = Math.round(frac * (n - 1));
      }
      const label = opts.axisDate(rows[i], span);
      if (!label || seen.has(label)) continue;
      seen.add(label);
      const anchor = k === 0 ? 'start' : k === count - 1 ? 'end' : 'middle';
      parts.push(`<text class="chart-axis" x="${xs[i].toFixed(1)}" y="${height - 8}" text-anchor="${anchor}">${escapeHtml(label)}</text>`);
    }

    if (Number.isFinite(opts.reference)) {
      const ry = y(opts.reference).toFixed(1);
      parts.push(`<line class="chart-reference" x1="${m.left}" x2="${m.left + plotW}" y1="${ry}" y2="${ry}"/>`);
    }

    for (const l of lines) {
      const segments = [];
      let current = [];
      rows.forEach((r, i) => {
        if (Number.isFinite(r[l.key])) current.push([xs[i], y(r[l.key])]);
        else if (current.length) {
          segments.push(current);
          current = [];
        }
      });
      if (current.length) segments.push(current);
      for (const seg of segments) {
        const d = seg.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join('');
        if (l.area && seg.length > 1) {
          const base = (m.top + plotH).toFixed(1);
          parts.push(`<path d="${d}L${seg[seg.length - 1][0].toFixed(1)},${base}L${seg[0][0].toFixed(1)},${base}Z" fill="url(#${id}-${l.key})"/>`);
        }
        parts.push(`<path class="chart-line" d="${d}" stroke="${l.color}" stroke-width="${l.width ?? 2.25}"/>`);
      }
      if (l.markers) {
        rows.forEach((r, i) => {
          if (!Number.isFinite(r[l.key])) return;
          parts.push(`<circle cx="${xs[i].toFixed(1)}" cy="${y(r[l.key]).toFixed(1)}" r="3.2" fill="${l.color}"/>`);
          if (opts.valueLabels && n <= Math.floor(plotW / 34)) {
            parts.push(`<text class="chart-value" x="${xs[i].toFixed(1)}" y="${(y(r[l.key]) - 9).toFixed(1)}" text-anchor="middle">${escapeHtml(opts.valueFormat(r[l.key], l.key))}</text>`);
          }
        });
      }
    }

    parts.push(`<g class="chart-cursor"><line class="chart-crosshair" y1="${m.top}" y2="${m.top + plotH}"/>`);
    for (const l of lines) parts.push(`<circle class="chart-dot" data-key="${l.key}" r="5" fill="${l.color}"/>`);
    parts.push('</g>');

    svg.innerHTML = parts.join('');
    geom = { xs, y, m, plotW, plotH, width, height };
    container.setAttribute('aria-valuemax', String(n - 1));
    placeCursor(selected);
  }

  function nearestIndexByValue(arr, target) {
    let lo = 0;
    let hi = arr.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0 && Math.abs(arr[lo - 1] - target) <= Math.abs(arr[lo] - target)) return lo - 1;
    return lo;
  }

  function placeCursor(i) {
    if (!geom) return;
    const row = opts.rows[i];
    const x = geom.xs[i];
    const cursor = svg.querySelector('.chart-cursor');
    const line = cursor?.querySelector('.chart-crosshair');
    line?.setAttribute('x1', x);
    line?.setAttribute('x2', x);
    for (const dot of svg.querySelectorAll('.chart-dot')) {
      const v = row[dot.dataset.key];
      dot.style.display = Number.isFinite(v) ? '' : 'none';
      if (Number.isFinite(v)) {
        dot.setAttribute('cx', x);
        dot.setAttribute('cy', geom.y(v));
      }
    }
    container.setAttribute('aria-valuenow', String(i));
    container.setAttribute('aria-valuetext', tooltipText(row));
  }

  function tooltipText(row) {
    const vals = opts.lines.map((l) => `${l.label} ${opts.valueFormat(row[l.key], l.key)}`).join(', ');
    return `${opts.xFormat(row)}: ${vals}`;
  }

  function showTooltip(i) {
    if (!geom) return;
    const row = opts.rows[i];
    tooltip.innerHTML =
      `<div class="chart-tooltip-title">${escapeHtml(opts.xFormat(row))}</div>` +
      opts.lines
        .map(
          (l) =>
            `<div class="chart-tooltip-row"><span><i style="background:${l.color}"></i>${escapeHtml(l.label)}</span><b>${escapeHtml(opts.valueFormat(row[l.key], l.key))}</b></div>`,
        )
        .join('');
    tooltip.classList.add('visible');
    const x = geom.xs[i];
    const tw = tooltip.offsetWidth;
    const left = x + 14 + tw > geom.width ? x - 14 - tw : x + 14;
    tooltip.style.transform = `translate(${Math.max(4, left)}px, ${geom.m.top}px)`;
  }

  const hideTooltip = () => tooltip.classList.remove('visible');

  function select(i, { notify = true, tooltipVisible = false } = {}) {
    const next = clampIndex(i);
    const changed = next !== selected;
    selected = next;
    placeCursor(selected);
    if (tooltipVisible) showTooltip(selected);
    if (notify && (changed || !tooltipVisible)) opts.onSelect?.(selected, opts.rows[selected]);
  }

  function indexAt(clientX) {
    if (!geom) return selected;
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * geom.width;
    return nearestIndexByValue(geom.xs, sx);
  }

  const onPointerMove = (e) => {
    if (e.pointerType === 'mouse' || dragging) select(indexAt(e.clientX), { tooltipVisible: true });
  };
  const onPointerDown = (e) => {
    dragging = true;
    if (e.pointerType === 'mouse') container.setPointerCapture?.(e.pointerId);
    select(indexAt(e.clientX), { tooltipVisible: true });
  };
  const onPointerUp = (e) => {
    dragging = false;
    if (e.pointerType !== 'mouse') hideTooltip();
  };
  const onPointerLeave = () => {
    if (!dragging) hideTooltip();
  };
  const onKeyDown = (e) => {
    const n = opts.rows.length;
    const page = Math.max(1, Math.round(n / 10));
    const map = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -page, PageUp: page };
    let next = null;
    if (e.key in map) next = selected + map[e.key];
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next === null) return;
    e.preventDefault();
    select(next, { tooltipVisible: true });
  };

  container.addEventListener('pointermove', onPointerMove);
  container.addEventListener('pointerdown', onPointerDown);
  container.addEventListener('pointerup', onPointerUp);
  container.addEventListener('pointercancel', onPointerUp);
  container.addEventListener('pointerleave', onPointerLeave);
  container.addEventListener('keydown', onKeyDown);
  container.addEventListener('blur', hideTooltip);

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }) : null;
  ro?.observe(container);

  draw();
  opts.onSelect?.(selected, opts.rows[selected]);

  return {
    update(next) {
      opts = { ...opts, ...next };
      selected = clampIndex(next.selectedIndex ?? selected);
      container.setAttribute('aria-label', opts.ariaLabel || 'Chart');
      draw();
      opts.onSelect?.(selected, opts.rows[selected]);
    },
    destroy() {
      ro?.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
