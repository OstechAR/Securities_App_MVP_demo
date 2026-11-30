/**
 * Accessible combobox suggestions for any search input rendered inside a
 * `[data-typeahead]` wrapper. Debounced, cancels in-flight requests, and
 * supports ↑/↓/Enter/Escape.
 */
import { escapeHtml } from '../dom.js';
import { isAbort } from '../api.js';

const DEBOUNCE_MS = 220;

export function enhanceTypeaheads(root, { search, onPick }) {
  for (const wrap of root.querySelectorAll('[data-typeahead]:not([data-enhanced])')) {
    wrap.dataset.enhanced = 'true';
    const input = wrap.querySelector('input');
    const list = wrap.querySelector('[role="listbox"]');
    let timer;
    let controller;
    let items = [];
    let active = -1;
    let lastQuery = '';

    const close = () => {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      active = -1;
    };

    const paint = () => {
      list.innerHTML = items
        .map(
          (r, i) =>
            `<li id="${list.id}-${i}" role="option" class="typeahead-option${i === active ? ' active' : ''}" aria-selected="${i === active}" data-index="${i}"><span class="mono">${escapeHtml(r.symbol)}</span><span class="typeahead-name">${escapeHtml(r.name)}</span></li>`,
        )
        .join('');
      list.hidden = !items.length;
      input.setAttribute('aria-expanded', String(items.length > 0));
      if (active >= 0) input.setAttribute('aria-activedescendant', `${list.id}-${active}`);
      else input.removeAttribute('aria-activedescendant');
    };

    const run = async (query) => {
      controller?.abort();
      controller = new AbortController();
      try {
        const data = await search(query, { signal: controller.signal });
        if (input.value.trim() !== query) return;
        items = (data.results || []).slice(0, 7);
        active = -1;
        paint();
      } catch (error) {
        if (!isAbort(error)) close();
      }
    };

    input.addEventListener('input', () => {
      const query = input.value.trim();
      clearTimeout(timer);
      if (query === lastQuery) return;
      lastQuery = query;
      if (!query) {
        controller?.abort();
        items = [];
        close();
        return;
      }
      timer = setTimeout(() => run(query), DEBOUNCE_MS);
    });

    input.addEventListener('keydown', (e) => {
      if (list.hidden || !items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        active = (active + delta + items.length) % items.length;
        paint();
      } else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        const pick = items[active];
        close();
        onPick(pick.symbol, pick, wrap);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });

    // pointerdown (not click) so the pick happens before the input blurs
    list.addEventListener('pointerdown', (e) => {
      const option = e.target.closest('[data-index]');
      if (!option) return;
      e.preventDefault();
      const pick = items[Number(option.dataset.index)];
      close();
      if (pick) onPick(pick.symbol, pick, wrap);
    });

    input.addEventListener('blur', () => setTimeout(close, 120));
    input.addEventListener('focus', () => {
      if (items.length && input.value.trim() === lastQuery) paint();
    });
  }
}
