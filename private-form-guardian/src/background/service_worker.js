// Service worker MV3 — sem import/export/top-level await
// Cria o menu de contexto e injeta o texto selecionado no popup via storage.session

const PREFILL_KEY = 'PFG_PREFILL';

chrome.runtime.onInstalled.addListener(() => {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: 'pfg-open',
        title: 'Private Form Guardian: abrir',
        contexts: ['selection', 'editable', 'page']
      }, () => {
        if (chrome.runtime.lastError) {
          console.error('[PFG] contextMenus.create error:', chrome.runtime.lastError.message);
        }
      });
    });
  } catch (e) {
    console.error('[PFG] onInstalled error:', e);
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (info.menuItemId !== 'pfg-open' || !tab?.id) return;
    const selected = info.selectionText || '';
    await chrome.storage.session.set({ [PREFILL_KEY]: selected });

    // Abre o popup (em MV3 isso funciona quando há uma action com default_popup)
    if (chrome.action?.openPopup) {
      await chrome.action.openPopup();
    }
  } catch (e) {
    console.error('[PFG] onClicked failed:', e);
  }
});

// Log simples para garantir que o worker subiu
console.log('[PFG] service worker loaded');
