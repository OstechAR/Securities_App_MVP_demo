/**
 * "Ask Aperture" assistant.
 *  - mobile:  modal bottom sheet with swipe-to-dismiss handle
 *  - tablet:  modal wide bottom sheet
 *  - desktop: non-modal docked panel, so the chart stays interactive while reading
 *
 * Supports follow-up questions, cancellation, retry, and renders answers via
 * a safe Markdown subset.
 */
import { isAbort } from '../api.js';
import { escapeHtml, html, setHtml } from '../dom.js';
import { icon } from '../icons.js';
import { SUGGESTIONS } from '../prompts.js';
import { renderMarkdown } from './markdown.js';

export function createAssistant({ root, api, getContext, getDevice }) {
  const state = { open: false, symbol: null, messages: [], controller: null, returnFocus: null };

  function isModal() {
    return getDevice().device !== 'desktop';
  }

  function shell() {
    const ctx = getContext();
    return html`<div class="assistant-backdrop" data-assistant-close></div>
      <section class="assistant" role="dialog" aria-modal="${isModal()}" aria-labelledby="assistantTitle" tabindex="-1">
        <div class="assistant-handle" aria-hidden="true"><span></span></div>
        <header class="assistant-head">
          <div class="assistant-title-wrap">
            <span class="assistant-mark">${icon('sparkle', { size: 18 })}</span>
            <div><h2 id="assistantTitle" class="assistant-title">Ask Aperture</h2><p class="muted small">${ctx.symbol ? `${ctx.symbol} · evidence from SEC filings & market data` : 'Evidence from SEC filings & market data'}</p></div>
          </div>
          <button type="button" class="icon-btn" data-assistant-close aria-label="Close assistant">${icon('close', { size: 18 })}</button>
        </header>
        <div class="assistant-log" id="assistantLog" aria-live="polite"></div>
        <form class="assistant-form" id="assistantForm">
          <label class="visually-hidden" for="assistantInput">Ask a question about ${ctx.symbol || 'this company'}</label>
          <textarea id="assistantInput" rows="1" maxlength="600" placeholder="Ask a follow-up question…" enterkeyhint="send"></textarea>
          <button type="submit" class="icon-btn icon-btn-gold" aria-label="Send question">${icon('send', { size: 18 })}</button>
        </form>
        <p class="assistant-disclaimer">Answers describe evidence; they are not investment advice. Verify against the original filings.</p>
      </section>`;
  }

  function renderLog() {
    const log = root.querySelector('#assistantLog');
    if (!log) return;
    if (!state.messages.length) {
      setHtml(
        log,
        html`<div class="assistant-empty"><p class="muted">Pick a starting point or type your own question.</p>
          <div class="suggestion-list">${SUGGESTIONS.map(([key, label]) => html`<button type="button" class="suggestion" data-action="ask" data-prompt="${key}">${icon('sparkle', { size: 14 })}${label}</button>`)}</div></div>`,
      );
      return;
    }
    const pending = Boolean(state.controller);
    log.innerHTML = state.messages
      .map((m, i) => {
        if (m.role === 'user') {
          return `<div class="msg msg-user"><div class="msg-bubble">${escapeHtml(m.text)}</div>${m.meta ? `<div class="msg-meta">${escapeHtml(m.meta)}</div>` : ''}</div>`;
        }
        if (m.role === 'error') {
          return `<div class="msg msg-error" role="alert"><p>${escapeHtml(m.text)}</p><button type="button" class="btn btn-small" data-assistant-retry="${i}">Retry</button></div>`;
        }
        return `<div class="msg msg-assistant"><div class="prose">${renderMarkdown(m.text)}</div></div>`;
      })
      .join('');
    if (pending) {
      log.insertAdjacentHTML('beforeend', '<div class="msg msg-assistant msg-pending" role="status"><span class="typing"><i></i><i></i><i></i></span><span class="muted small">Reading evidence…</span><button type="button" class="btn btn-ghost btn-small" data-assistant-cancel>Stop</button></div>');
    }
    log.scrollTop = log.scrollHeight;
    const input = root.querySelector('#assistantInput');
    const send = root.querySelector('#assistantForm [type="submit"]');
    if (input) input.disabled = pending;
    if (send) send.disabled = pending;
  }

  function open() {
    const ctx = getContext();
    if (ctx.symbol !== state.symbol) {
      cancel();
      state.messages = [];
      state.symbol = ctx.symbol;
    }
    if (!state.open) {
      state.returnFocus = document.activeElement;
      state.open = true;
      setHtml(root, shell());
      root.hidden = false;
      root.dataset.modal = String(isModal());
      document.body.classList.toggle('scroll-locked', isModal());
      document.body.classList.toggle('assistant-docked', !isModal());
      requestAnimationFrame(() => root.classList.add('open'));
      bind();
    }
    renderLog();
    const panel = root.querySelector('.assistant');
    // Avoid popping the on-screen keyboard on touch devices.
    if (getDevice().touch) panel?.focus();
    else root.querySelector('#assistantInput')?.focus();
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    root.classList.remove('open');
    document.body.classList.remove('scroll-locked', 'assistant-docked');
    setTimeout(() => {
      if (!state.open) {
        root.hidden = true;
        root.innerHTML = '';
      }
    }, 220);
    if (state.returnFocus?.isConnected) state.returnFocus.focus();
  }

  function cancel() {
    state.controller?.abort();
    state.controller = null;
  }

  async function ask(payload, meta) {
    open();
    if (state.controller) cancel();
    state.messages.push({ role: 'user', text: payload.question, meta, payload });
    await send(payload);
  }

  async function send(payload) {
    const ctx = getContext();
    const controller = new AbortController();
    const thread = state.messages; // a symbol change replaces the thread
    state.controller = controller;
    renderLog();
    try {
      const data = await api.ask(
        { symbol: ctx.symbol, question: payload.question, selectedDate: payload.selectedDate ?? null, selectedRange: ctx.range, context: payload.context ?? null },
        { signal: controller.signal },
      );
      if (state.controller !== controller || state.messages !== thread) return;
      state.messages.push({ role: 'assistant', text: data.answer || 'No answer was returned for this question.' });
    } catch (error) {
      if (state.messages !== thread) return;
      if (isAbort(error)) {
        if (!state.controller) state.messages.push({ role: 'error', text: 'Stopped. You can retry the question.', payload });
      } else if (state.controller === controller) {
        state.messages.push({ role: 'error', text: error.message || 'The assistant is unavailable right now.', payload });
      }
    } finally {
      if (state.controller === controller) state.controller = null;
      renderLog();
    }
  }

  function bind() {
    const form = root.querySelector('#assistantForm');
    const input = root.querySelector('#assistantInput');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const question = input.value.trim();
      if (!question || state.controller) return;
      input.value = '';
      autoSize(input);
      ask({ question });
    });
    input.addEventListener('input', () => autoSize(input));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        form.requestSubmit();
      }
    });
    bindSwipe();
  }

  function onClick(e) {
    if (e.target.closest('[data-assistant-close]')) close();
    else if (e.target.closest('[data-assistant-cancel]')) {
      const c = state.controller;
      state.controller = null;
      c?.abort();
    } else {
      const retry = e.target.closest('[data-assistant-retry]');
      if (retry && !state.controller) {
        const msg = state.messages[Number(retry.dataset.assistantRetry)];
        state.messages.splice(Number(retry.dataset.assistantRetry), 1);
        if (msg?.payload) send(msg.payload);
      }
    }
  }

  function autoSize(el) {
    el.style.height = 'auto';
    el.style.height = `${Math.min(140, el.scrollHeight)}px`;
  }

  function bindSwipe() {
    const handle = root.querySelector('.assistant-handle');
    const panel = root.querySelector('.assistant');
    let startY = null;
    handle.addEventListener('pointerdown', (e) => {
      startY = e.clientY;
      handle.setPointerCapture(e.pointerId);
      panel.style.transition = 'none';
    });
    handle.addEventListener('pointermove', (e) => {
      if (startY === null) return;
      panel.style.transform = `translateY(${Math.max(0, e.clientY - startY)}px)`;
    });
    const end = (e) => {
      if (startY === null) return;
      const dy = e.clientY - startY;
      startY = null;
      panel.style.transition = '';
      panel.style.transform = '';
      if (dy > 90) close();
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  root.addEventListener('click', onClick);
  document.addEventListener('keydown', (e) => {
    if (!state.open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab' && isModal()) {
      // Keep focus inside the modal sheet.
      const focusables = [...root.querySelectorAll('button:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]')];
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  return {
    ask,
    open,
    close,
    get isOpen() {
      return state.open;
    },
    /** Device class changed: re-mount so modal/docked behaviour matches. */
    relayout() {
      if (!state.open) return;
      root.dataset.modal = String(isModal());
      root.querySelector('.assistant')?.setAttribute('aria-modal', String(isModal()));
      document.body.classList.toggle('scroll-locked', isModal());
      document.body.classList.toggle('assistant-docked', !isModal());
    },
    reset() {
      cancel();
      state.messages = [];
      state.symbol = null;
      if (state.open) close();
    },
  };
}
