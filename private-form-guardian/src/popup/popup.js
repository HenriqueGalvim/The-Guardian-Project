import { detectPII, maskPII } from '../shared/pii.js';

const PREFILL_KEY = 'PFG_PREFILL';
const LM_OPTS = { output: { language: 'en' } }; // força idioma sempre

const $ = s => document.querySelector(s);
const input = $('#input'), output = $('#output'), status = $('#status');
const progressBar = $('#bar');
const blockSizeInput = $('#blockSize');
const modelBadge = $('#modelBadge');
const providerBadge = $('#providerBadge');
const diffBox = $('#diff');
const toggleDiff = $('#toggleDiff');

// Helpers seguros:
const LM = () => window.LanguageModel;
const lmAvailability = (opts={}) => LM()?.availability?.({ ...LM_OPTS, ...opts });
const lmCreate       = (opts={}) => LM()?.create?.({ ...LM_OPTS, ...opts });
const lmParams       = () => LM()?.params?.();

function setStatus(t){ status.textContent = t || ''; }
function setProgress(p){ progressBar.style.width = `${Math.max(0, Math.min(100, Number(p) || 0))}%`; }
function asText(res){
  if (res == null) return '';
  if (typeof res === 'string') return res;
  if (typeof res.result === 'string') return res.result;
  if (typeof res.content === 'string') return res.content;
  if (typeof res.output === 'string') return res.output;
  if (Array.isArray(res.output)) return res.output.map(x => x?.content ?? '').join('\n');
  try { return JSON.stringify(res); } catch { return String(res); }
}

// Diff (mantido)
function wordDiff(a, b) {
  const A = String(a || '').split(/\s+/);
  const B = String(b || '').split(/\s+/);
  const dp = Array(A.length+1).fill(0).map(()=>Array(B.length+1).fill(0));
  for (let i= A.length-1; i>=0; i--) for (let j= B.length-1; j>=0; j--)
    dp[i][j] = (A[i] === B[j]) ? dp[i+1][j+1]+1 : Math.max(dp[i+1][j], dp[i][j+1]);
  let i=0, j=0, out=[];
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { out.push(A[i]); i++; j++; }
    else if (dp[i+1][j] >= dp[i][j+1]) { out.push(`<span class="del">${A[i]}</span>`); i++; }
    else { out.push(`<span class="ins">${B[j]}</span>`); j++; }
  }
  while (i < A.length) out.push(`<span class="del">${A[i++]}</span>`);
  while (j < B.length) out.push(`<span class="ins">${B[j++]}</span>`);
  return out.join(' ');
}

let currentReqId = null;
let streamingBuffer = '';

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg) return;

  if (msg.type === 'PF_GUARD_PROMPT_PROGRESS') {
    if (msg.id === currentReqId && typeof msg.partial === 'string') {
      streamingBuffer += msg.partial;
      output.value = streamingBuffer;
      if (toggleDiff.checked) diffBox.innerHTML = wordDiff(input.value, output.value);
    }
    if (typeof msg.progress === 'number') setProgress(msg.progress);
  }
});

async function askPage(payload, timeoutMs=120000) {
  const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
  if (!tab?.id) throw new Error('No active tab');
  const req = chrome.tabs.sendMessage(tab.id, { type:'RUN_PROMPT', payload });
  const timeout = new Promise((_, rej) =>
    setTimeout(() => rej(new Error('Tempo excedido pelo modelo local.')), timeoutMs)
  );
  return Promise.race([req, timeout]);
}

function chunkText(txt, maxWords) {
  const words = String(txt || '').split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return [words.join(' ')];
  const out = [];
  for (let i = 0; i < words.length; i += maxWords) out.push(words.slice(i, i + maxWords).join(' '));
  return out;
}

async function runTaskChunkedStreaming(task, text) {
  const blockSize = Math.max(120, Math.min(400, Number(blockSizeInput?.value) || 280));
  const parts = chunkText(text, blockSize);

  streamingBuffer = '';
  output.value = '';
  setProgress(0);
  providerBadge.textContent = '—';
  providerBadge.style.background = '#2a2f55';
  providerBadge.style.color = '#cbd1ff';
  if (toggleDiff?.checked) diffBox.innerHTML = '';

  let providerSeen = null;

  for (let i = 0; i < parts.length; i++) {
    const id = 'pf_' + Math.random().toString(36).slice(2);
    currentReqId = id;
    setStatus(`Processing block ${i+1}/${parts.length}…`);

    const res = await askPage({
      id,
      meta: { task },
      user: parts[i],
      streaming: true,
      options: LM_OPTS  // <— garante idioma em TODAS as requisições
    });

    if (!providerSeen && res?.provider) {
      providerSeen = res.provider;
      providerBadge.textContent = providerSeen;
      if (providerSeen === 'native') {
        providerBadge.style.background = '#15361c'; providerBadge.style.color = '#6ce48b';
      } else {
        providerBadge.style.background = '#2a2f55'; providerBadge.style.color = '#cbd1ff';
      }
    }

    const finalPiece = asText(res);
    if (finalPiece) {
      if (!streamingBuffer.endsWith(finalPiece)) {
        streamingBuffer += (streamingBuffer && !streamingBuffer.endsWith('\n') ? '\n' : '') + finalPiece;
      }
      output.value = streamingBuffer;
      if (toggleDiff?.checked) diffBox.innerHTML = wordDiff(input.value, output.value);
    }
    setProgress(Math.round(((i+1) / parts.length) * 100));
  }

  currentReqId = null;
  setStatus('Finished');
  return streamingBuffer.trim();
}

// Botões
$('#review').onclick = async () => {
  setStatus('Revisando…');
  try {
    const text = await runTaskChunkedStreaming('proofread', input.value);
    output.value = text;
    if (toggleDiff?.checked) diffBox.innerHTML = wordDiff(input.value, output.value);
  } catch (e) { setStatus(e.message || 'Erro'); }
};

$('#rewrite').onclick = async () => {
  setStatus('Reescrevendo…');
  try {
    const text = await runTaskChunkedStreaming('rewriteFormal', input.value);
    output.value = text;
    if (toggleDiff?.checked) diffBox.innerHTML = wordDiff(input.value, output.value);
  } catch (e) { setStatus(e.message || 'Erro'); }
};

$('#summary').onclick = async () => {
  setStatus('Resumindo…');
  try {
    const text = await runTaskChunkedStreaming('summarizeSafe', input.value);
    output.value = text;
    if (toggleDiff?.checked) diffBox.innerHTML = wordDiff(input.value, output.value);
  } catch (e) { setStatus(e.message || 'Erro'); }
};

$('#sanitize').onclick = async () => {
  const hits = detectPII(input.value);
  let heur = null;
  try {
    const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
    if (tab?.id) {
      heur = await chrome.tabs.sendMessage(tab.id, { type:'PII_HEURISTIC', text: input.value });
    }
  } catch {}
  output.value = maskPII(input.value);
  setStatus(`PII (regex): ${hits.join(', ') || 'none'}${heur?.json?.pii_types?.length ? ` | PII (heur): ${heur.json.pii_types.join(', ')} [${heur.json.risk}]` : ''}`);
  if (toggleDiff?.checked) diffBox.innerHTML = wordDiff(input.value, output.value);
};

$('#apply').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
  if (tab?.id) await chrome.tabs.sendMessage(tab.id, { type:'APPLY_TEXT', payload:{ text: output.value || input.value } });
  setStatus('Applied');
};

$('#clear').onclick = () => {
  input.value=''; output.value=''; setStatus(''); setProgress(0);
  providerBadge.textContent='—';
  if (toggleDiff?.checked) diffBox.innerHTML='';
};

toggleDiff?.addEventListener('change', () => {
  diffBox.style.display = toggleDiff.checked ? '' : 'none';
  if (toggleDiff.checked) diffBox.innerHTML = wordDiff(input.value, output.value);
});

// Prefill + badge
document.addEventListener('DOMContentLoaded', async () => {
  try {
    const sess = await chrome.storage.session.get(PREFILL_KEY);
    if (sess?.[PREFILL_KEY]) {
      input.value = sess[PREFILL_KEY] || '';
      await chrome.storage.session.remove(PREFILL_KEY);
    } else {
      const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
      if (tab?.id) {
        const res = await chrome.tabs.sendMessage(tab.id, { type:'GET_SELECTION_OR_INPUT' });
        if (res?.text) input.value = res.text;
      }
    }
  } catch {}

  try {
    const avail = await window.LanguageModel?.availability?.(LM_OPTS);
    modelBadge.textContent = `Model: ${avail || 'unknown'}`;
    modelBadge.style.background = avail === 'available' ? '#15361c' : '#3a2a2a';
    modelBadge.style.color = avail === 'available' ? '#6ce48b' : '#f2a4a4';
  } catch {
    modelBadge.textContent = 'Model: —';
  }
});

// atalhos
document.addEventListener('keydown', (e) => {
  if (!e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'r') return $('#review').click();
  if (k === 'w') return $('#rewrite').click();
  if (k === 'u') return $('#summary').click();
  if (k === 'i') return $('#sanitize').click();
  if (k === 'a') return $('#apply').click();
  if (k === 'c') return $('#clear').click();
});
