// Executa no CONTEXTO DA PÁGINA (injetado pelo content_script).
// - Intercepta submit/click de <form>
// - Exibe overlay "Sanitize Before Send"
// - Chama on-device AI via LanguageModel, caindo pra prompt() quando nativo não existir
// - Reporta progresso/parciais ao popup via window.postMessage
// - Logs de depuração controláveis por flag

(() => {
  const DEBUG = false;
  const log = (...a) => DEBUG && console.log('[PFG:bridge]', ...a);

  // ---- Configuração Prompt API
  const LM_OPTS = { output: { language: 'en' } };
  const DEFAULT_OPTS = LM_OPTS;
  let lmSession = null;

  function ensureActivationUI() {
    return new Promise((resolve) => {
      if (navigator.userActivation.isActive) return resolve(true);
      const ov = document.createElement('div');
      ov.style.cssText =
        'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font:14px system-ui,-apple-system,Segoe UI,Roboto;';
      ov.innerHTML =
        '<button id="pfg-activate" style="padding:10px 16px;border-radius:8px;border:0;background:#4c33a6;color:#fff;cursor:pointer;">Clique para ativar a IA local</button>';
      document.documentElement.appendChild(ov);
      ov.querySelector('#pfg-activate').addEventListener('click', () => { ov.remove(); resolve(true); }, { once: true });
    });
  }

  async function ensureLM() {
    await ensureActivationUI();
    if (!('LanguageModel' in window)) throw new Error('AI_UNAVAILABLE');
    const avail = await window.LanguageModel.availability(DEFAULT_OPTS);
    if (avail === 'unavailable') throw new Error('DEVICE_UNSUPPORTED');
    if (lmSession) return lmSession;
    lmSession = await window.LanguageModel.create({
      ...DEFAULT_OPTS,
      monitor(m) {
        m.addEventListener('downloadprogress', (e) => {
          const pct = e.total ? (e.loaded / e.total) * 100 : e.loaded * 100;
          post({ type: 'PF_GUARD_PROMPT_PROGRESS', id: '_dl', progress: Number(pct.toFixed(1)) });
        });
      }
    });
    return lmSession;
  }

  function sysPromptFor(task) {
    if (task === 'proofread') return 'You are a grammar corrector. Output corrected text only. Preserve paragraph breaks. No explanations.';
    if (task === 'rewriteFormal') return 'Rewrite the input in a formal tone. Output rewritten text only. No explanations.';
    if (task === 'summarizeSafe') return 'Summarize the INPUT into short bullet-like lines. Final line must be: "Sensitive info: yes/no". Output plain text only.';
    if (task === 'piiHeuristic') {
      return `You analyze INPUT and output ONLY a strict JSON object with keys: pii_types (array of strings), risk (one of "low","medium","high").
Allowed pii_types: ["email","cpf","cnpj","phone","cep","credit_card","name","address","other"].
No other text.`;
    }
    return 'You are a helpful editor. Return only the final text.';
  }

  function buildPrompt(system, user) {
    return `System:\n${system}\n\nUser:\n${user || ''}\n\nAssistant:`;
  }

  async function tryNativeProofreader(text) {
    try {
      const P = globalThis.Proofreader || globalThis.proofreader || globalThis.proofreaderApi;
      if (P?.create) { const s = await P.create(); if (s?.proofread) return { ok: true, out: await s.proofread(text) }; }
    } catch {}
    try {
      const R = globalThis.Rewriter || globalThis.rewriter;
      if (R?.create) {
        const s = await R.create();
        if (s?.proofread) return { ok: true, out: await s.proofread(text) };
        if (s?.rewrite)  return { ok: true, out: await s.rewrite(text, { style: 'proofread' }) };
      }
    } catch {}
    return { ok: false };
  }

  async function tryNativeSummarizer(text) {
    try {
      const S = globalThis.Summarizer || globalThis.summarizer;
      if (S?.create) { const s = await S.create(); if (s?.summarize) return { ok: true, out: await s.summarize(text) }; }
    } catch {}
    return { ok: false };
  }

  async function tryNativeRewriterFormal(text) {
    try {
      const R = globalThis.Rewriter || globalThis.rewriter;
      if (R?.create) { const s = await R.create(); if (s?.rewrite) return { ok: true, out: await s.rewrite(text, { style: 'formal' }) }; }
    } catch {}
    try {
      const W = globalThis.Writer || globalThis.writer;
      if (W?.create) { const s = await W.create(); if (s?.rewrite) return { ok: true, out: await s.rewrite(text, { style: 'formal' }) }; }
    } catch {}
    return { ok: false };
  }

  async function runPromptOnce({ system, user, id, streaming, options }) {
    const session = await ensureLM();
    const content = buildPrompt(system, user);
    const opts = options || DEFAULT_OPTS;
    log('runPromptOnce', { streaming, opts });

    if (streaming) {
      let acc = '';
      const stream = session.promptStreaming(content, opts);
      for await (const chunk of stream) {
        const piece = typeof chunk === 'string' ? chunk : (chunk?.content ?? '');
        if (piece) {
          acc += piece;
          post({ type: 'PF_GUARD_PROMPT_PROGRESS', id, partial: piece });
        }
      }
      return acc;
    } else {
      return session.prompt(content, opts);
    }
  }

  async function runPIIHeuristic(text) {
    const session = await ensureLM();
    const schema = {
      type: "object",
      properties: {
        pii_types: { type: "array", items: { type: "string" } },
        risk: { type: "string", enum: ["low", "medium", "high"] }
      },
      required: ["pii_types", "risk"],
      additionalProperties: false
    };
    const sys = sysPromptFor('piiHeuristic');
    const content = buildPrompt(sys, text);
    const raw = await session.prompt(content, { ...DEFAULT_OPTS, responseConstraint: schema, omitResponseConstraintInput: true });
    try { return JSON.parse(raw); } catch { return { pii_types: [], risk: "low" }; }
  }

  // ---- Mensageria popup/content <-> page
  const post = (p) => window.postMessage(p, '*');

  window.addEventListener('message', async (ev) => {
    const d = ev.data;
    if (!d) return;

    if (d.type === 'PF_GUARD_PROMPT_REQ') {
      const { id, meta, user, streaming, options } = d.payload || {};
      const task = meta?.task || 'generic';
      try {
        await ensureActivationUI();

        if (task === 'proofread') {
          const n = await tryNativeProofreader(user);
          if (n.ok) return post({ type: 'PF_GUARD_PROMPT_RES', id, result: n.out, provider: 'native' });
        } else if (task === 'summarizeSafe') {
          const n = await tryNativeSummarizer(user);
          if (n.ok) return post({ type: 'PF_GUARD_PROMPT_RES', id, result: n.out, provider: 'native' });
        } else if (task === 'rewriteFormal') {
          const n = await tryNativeRewriterFormal(user);
          if (n.ok) return post({ type: 'PF_GUARD_PROMPT_RES', id, result: n.out, provider: 'native' });
        }

        const system = sysPromptFor(task);
        const result = await runPromptOnce({ system, user, id, streaming, options: options || LM_OPTS });
        post({ type: 'PF_GUARD_PROMPT_RES', id, result, provider: 'prompt' });
      } catch (e) {
        post({ type: 'PF_GUARD_PROMPT_RES', id, error: e?.message || String(e) });
      }
      return;
    }

    if (d.type === 'PF_GUARD_PII_REQ') {
      const { id, text } = d;
      try {
        const json = await runPIIHeuristic(text || '');
        post({ type: 'PF_GUARD_PII_RES', id, json });
      } catch (e) {
        post({ type: 'PF_GUARD_PII_RES', id, error: e?.message || String(e) });
      }
    }
  });

  // ---------------- Overlay + Interceptores ----------------
  const Overlay = (() => {
    let ov = null, txtArea = null, status = null, applyBtn = null, cancelBtn = null;
    let reviewBtn = null, rewriteBtn = null, summaryBtn = null, sanitizeBtn = null, sendAnywayBtn = null;
    let targetForm = null, originalSubmitter = null;

    function ensureOverlay() {
      if (ov) return ov;
      ov = document.createElement('div');
      ov.id = 'pfg-overlay';
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.45);display:none;align-items:center;justify-content:center;';
      const panel = document.createElement('div');
      panel.style.cssText = 'width:640px;max-width:92vw;max-height:90vh;background:#0f1220;color:#e3e6f0;border:1px solid #262a40;border-radius:14px;box-shadow:0 8px 40px rgba(0,0,0,.35);display:flex;flex-direction:column;';
      panel.innerHTML = `
        <div style="padding:12px 14px;border-bottom:1px solid #262a40;display:flex;gap:8px;align-items:center;">
          <strong>Sanitize Before Send</strong>
          <span id="pfg_status" style="color:#9aa0b4;margin-left:auto;font-size:12px;">Ready</span>
        </div>
        <div style="padding:12px 14px;display:grid;grid-template-columns:1fr;gap:10px;overflow:auto;">
          <textarea id="pfg_text" style="width:100%;min-height:200px;background:#171a2b;color:#e3e6f0;border:1px solid #232744;border-radius:10px;padding:10px;"></textarea>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;">
            <button id="pfg_review">Review</button>
            <button id="pfg_rewrite">Rewrite (formal)</button>
            <button id="pfg_summary">Safe Summary</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;">
            <button id="pfg_sanitize">Sanitize PII</button>
            <button id="pfg_apply">Apply to field</button>
            <button id="pfg_send">Send anyway</button>
          </div>
        </div>
        <div style="padding:10px 14px;border-top:1px solid #262a40;display:flex;gap:10px;justify-content:flex-end;">
          <button id="pfg_cancel">Cancel</button>
        </div>
      `;
      panel.querySelectorAll('button').forEach(b => {
        b.style.cssText = 'background:#1d2140;color:#e3e6f0;border:1px solid #2a2f55;border-radius:10px;padding:10px;cursor:pointer;';
        b.onmouseenter = () => { b.style.background = '#222651'; b.style.borderColor = '#3a4180'; };
        b.onmouseleave = () => { b.style.background = '#1d2140'; b.style.borderColor = '#2a2f55'; };
      });
      ov.appendChild(panel);
      document.documentElement.appendChild(ov);

      txtArea = panel.querySelector('#pfg_text');
      status = panel.querySelector('#pfg_status');
      applyBtn = panel.querySelector('#pfg_apply');
      cancelBtn = panel.querySelector('#pfg_cancel');
      reviewBtn = panel.querySelector('#pfg_review');
      rewriteBtn = panel.querySelector('#pfg_rewrite');
      summaryBtn = panel.querySelector('#pfg_summary');
      sanitizeBtn = panel.querySelector('#pfg_sanitize');
      sendAnywayBtn = panel.querySelector('#pfg_send');

      cancelBtn.onclick = close;

      // ações
      reviewBtn.onclick = () => runTask('proofread');
      rewriteBtn.onclick = () => runTask('rewriteFormal');
      summaryBtn.onclick = () => runTask('summarizeSafe');
      sanitizeBtn.onclick = sanitizeLocal;
      applyBtn.onclick = applyToField;
      sendAnywayBtn.onclick = sendAnyway;

      return ov;
    }

    function open(initialText, form, submitter) {
      ensureOverlay();
      targetForm = form || null;
      originalSubmitter = submitter || null;
      txtArea.value = initialText || '';
      status.textContent = 'Ready';
      ov.style.display = 'flex';
      log('overlay open');
    }

    function close() {
      if (!ov) return;
      ov.style.display = 'none';
      targetForm = null;
      originalSubmitter = null;
      log('overlay close');
    }

    function sanitizeLocal() {
      status.textContent = 'Sanitizing PII…';
      try {
        const masked = txtArea.value
          .replace(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi, (m)=>m.replace(/[^@]/g,'*'))
          .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, (m)=>m.replace(/\d/g,'*')) // CPF
          .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, (m)=>m.replace(/\d/g,'*')) // CNPJ
          .replace(/\b\d{5}-?\d{3}\b/g, (m)=>m.replace(/\d/g,'*')) // CEP
          .replace(/\b(\+?\d{1,3}\s?)?(\(?\d{2}\)?\s?)?\d{4,5}-?\d{4}\b/g, (m)=>m.replace(/\d/g,'*')) // phone
          .replace(/\b(?:\d[ -]*?){13,19}\b/g, (m)=>m.replace(/\d/g,'*')); // card
        txtArea.value = masked;
      } catch {}
      status.textContent = 'PII sanitized';
    }

    function applyToField() {
      const el = document.activeElement;
      if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /text|search|email|tel|url|number/.test(el.type)))) {
        el.value = txtArea.value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (el && el.isContentEditable) {
        el.textContent = txtArea.value;
      } else if (targetForm) {
        const ta = targetForm.querySelector('textarea, input[type="text"], input[type="search"], [contenteditable="true"]');
        if (ta) {
          if (ta.isContentEditable) ta.textContent = txtArea.value;
          else { ta.value = txtArea.value; ta.dispatchEvent(new Event('input', { bubbles: true })); }
        }
      }
      status.textContent = 'Applied';
    }

    function sendAnyway() {
      close();
      if (targetForm) {
        // re-dispara submit como o usuário faria
        if (originalSubmitter && typeof originalSubmitter.click === 'function') {
          originalSubmitter.click();
        } else {
          targetForm.submit();
        }
      }
    }

    async function runTask(task) {
      status.textContent = 'Processing…';
      const id = 'pf_' + Math.random().toString(36).slice(2);

      try {
        // tenta nativo primeiro
        let n = null;
        if (task === 'proofread') n = await tryNativeProofreader(txtArea.value);
        else if (task === 'summarizeSafe') n = await tryNativeSummarizer(txtArea.value);
        else if (task === 'rewriteFormal') n = await tryNativeRewriterFormal(txtArea.value);

        if (n?.ok) {
          txtArea.value = typeof n.out === 'string' ? n.out : (n.out?.content || txtArea.value);
          status.textContent = 'Finished (native)';
          return;
        }

        // fallback: Prompt
        const system = sysPromptFor(task);
        const res = await runPromptOnce({
          system,
          user: txtArea.value,
          id,
          streaming: true,
          options: LM_OPTS
        });

        txtArea.value = typeof res === 'string' ? res : (res?.content || txtArea.value);
        status.textContent = 'Finished (prompt)';
      } catch (e) {
        status.textContent = e?.message || 'Error';
      }
    }

    return { open };
  })();

  // -------- Interceptadores de submit/click (captura + robustez SPA/Shadow DOM) --------
  function getFormText(form) {
    const el = form?.querySelector('textarea, input[type="text"], input[type="search"], input[type="email"], [contenteditable="true"]');
    if (!el) return '';
    if (el.isContentEditable) return el.textContent || '';
    return el.value || '';
  }

  function openOverlayFor(event, form, submitter) {
    try {
      const sel = window.getSelection()?.toString() || '';
      const text = sel || getFormText(form);
      if (!text) return; // sem texto, não intercepta
      event.preventDefault();
      Overlay.open(text, form, submitter);
      log('intercepted', { submitter, textPreview: text.slice(0,60) });
    } catch (e) {
      log('openOverlayFor error', e);
    }
  }

  // submit (captura)
  document.addEventListener('submit', (ev) => {
    const form = ev.target;
    if (!form || form.__pfgBypass) return;
    openOverlayFor(ev, form, ev.submitter || null);
  }, true);

  document.addEventListener('click', (ev) => {
    const btn = ev.target && ev.target.closest('button, input[type="submit"]');
    if (!btn) return;
    const form = btn.form || btn.closest('form');
    if (!form || form.__pfgBypass) return;
    openOverlayFor(ev, form, btn);
  }, true);


  const mo = new MutationObserver(() => {});
  mo.observe(document.documentElement, { childList: true, subtree: true });

  log('Bridge carregado na página');
  window.addEventListener('message', (e) => {
    if (e.data?.type === 'PING_PF_GUARD') log('Ping recebido no bridge');
  });
})();
