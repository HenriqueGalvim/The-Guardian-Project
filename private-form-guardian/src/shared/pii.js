// Regex determinísticos + utilitários
const patterns = {
  email: /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi,
  cpf: /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g,
  cnpj: /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g,
  cep: /\b\d{5}-?\d{3}\b/g,
  phone: /\b(\+?\d{1,3}\s?)?(\(?\d{2}\)?\s?)?\d{4,5}-?\d{4}\b/g,
  credit_card: /\b(?:\d[ -]*?){13,19}\b/g
  // Obs.: RG e "nome próprio" não têm formato determinístico — sugerimos usar heurística IA
};

export function detectPII(text) {
  const hits = [];
  for (const [k, rx] of Object.entries(patterns)) {
    rx.lastIndex = 0;
    if (rx.test(text)) hits.push(k);
  }
  return [...new Set(hits)];
}

export function maskPII(text) {
  return String(text || '')
    .replaceAll(patterns.email, m => m.replace(/[^@]/g, '*'))
    .replaceAll(patterns.cpf, m => m.replace(/\d/g, '*'))
    .replaceAll(patterns.cnpj, m => m.replace(/\d/g, '*'))
    .replaceAll(patterns.cep, m => m.replace(/\d/g, '*'))
    .replaceAll(patterns.phone, m => m.replace(/\d/g, '*'))
    .replaceAll(patterns.credit_card, m => m.replace(/\d/g, '*'));
}
