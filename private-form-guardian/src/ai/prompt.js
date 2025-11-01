export async function ensureLocalModel({ onStatus } = {}) {
  if (!('ai' in self) || !('languageModel' in ai)) {
    throw new Error('On-device AI unavailable');
  }

  const availability = await ai.languageModel.availability();
  if (onStatus) onStatus(availability); // 'no' | 'after-download' | 'readily'

  if (availability === 'readily') {
    return ai.languageModel.create();
  }

  if (availability === 'after-download') {
    // Esta chamada inicia o download do modelo em background.
    const session = await ai.languageModel.create();
    if (onStatus) onStatus('downloading');

    // Aguardar “pronto”: tentativas com backoff simples
    for (let i = 0; i < 30; i++) { // ~30s total
      const a = await ai.languageModel.availability();
      if (a === 'readily') {
        if (onStatus) onStatus('ready');
        return session; // ok usar
      }
      await new Promise(r => setTimeout(r, 1000));
    }
    throw new Error('Model download taking too long');
  }

  throw new Error('On-device AI unavailable');
}

export async function runPrompt({ system, user, schema, onStatus }) {
  const session = await ensureLocalModel({ onStatus });
  const options = {};
  if (schema) options.response = { format: 'json_schema', schema };
  const msgs = [];
  if (system) msgs.push({ role: 'system', content: system });
  msgs.push({ role: 'user', content: user });

  const res = await session.prompt(msgs, options);
  return res;
}
