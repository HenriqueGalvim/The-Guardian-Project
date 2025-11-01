// Injeta o bridge na página + relay content<->page + utilitários

(() => {
  // ---- injeção do bridge no contexto da PÁGINA ----
  const scriptURL = chrome.runtime.getURL('src/content/page_bridge.js');
  const el = document.createElement('script');
  el.src = scriptURL;
  el.defer = true;
  el.addEventListener('load', () => el.remove()); // remove só após carregar
  (document.head || document.documentElement).appendChild(el);

  // ---- relay: PAGE -> POPUP (progress / result) ----
  window.addEventListener('message', (ev) => {
    const d = ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'PF_GUARD_PROMPT_PROGRESS' || d.type === 'PF_GUARD_PROMPT_RES' || d.type === 'PF_GUARD_PII_RES') {
      chrome.runtime.sendMessage(d);
    }
  });

  // ---- POPUP -> PAGE ----
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    // Execução de prompt
    if (msg?.type === 'RUN_PROMPT') {
      const id = msg?.payload?.id;
      const once = (ev) => {
        const d = ev.data;
        if (!d || d.type !== 'PF_GUARD_PROMPT_RES' || d.id !== id) return;
        window.removeEventListener('message', once);
        sendResponse({ result: d.result, error: d.error, provider: d.provider });
      };
      window.addEventListener('message', once);
      window.postMessage({ type: 'PF_GUARD_PROMPT_REQ', payload: msg.payload }, '*');
      return true; // async
    }

    // Heurística PII
    if (msg?.type === 'PII_HEURISTIC') {
      const id = 'pii_' + Math.random().toString(36).slice(2);
      const once = (ev) => {
        const d = ev.data;
        if (!d || d.type !== 'PF_GUARD_PII_RES' || d.id !== id) return;
        window.removeEventListener('message', once);
        sendResponse({ json: d.json, error: d.error });
      };
      window.addEventListener('message', once);
      window.postMessage({ type: 'PF_GUARD_PII_REQ', id, text: msg.text }, '*');
      return true;
    }

    // Obter seleção ou campo focado
    if (msg?.type === 'GET_SELECTION_OR_INPUT') {
      let text = '';
      const sel = window.getSelection();
      if (sel && sel.rangeCount) text = sel.toString();

      if (!text) {
        const el = document.activeElement;
        const isInput = el && (el.tagName === 'TEXTAREA' ||
          (el.tagName === 'INPUT' && /text|search|email|tel|url|number/.test(el.type)) ||
          el.isContentEditable);
        if (isInput) text = el.value || el.innerText || el.textContent || '';
      }
      sendResponse({ text });
      return true;
    }

    // Aplicar texto no campo focado
    if (msg?.type === 'APPLY_TEXT') {
      const value = msg?.payload?.text || '';
      const el = document.activeElement;
      if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /text|search|email|tel|url|number/.test(el.type)))) {
        el.value = value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        sendResponse({ ok: true });
        return true;
      }
      if (el && el.isContentEditable) {
        el.textContent = value;
        sendResponse({ ok: true });
        return true;
      }
      // fallback (seleção)
      try {
        document.execCommand('insertText', false, value);
        sendResponse({ ok: true });
      } catch {
        sendResponse({ ok: false });
      }
      return true;
    }

    return false;
  });

})();
