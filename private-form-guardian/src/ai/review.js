import { runPrompt } from './prompt.js';
export async function grammarReview(text, locale = 'pt-BR', onStatus) {
  const system = `You are a grammar reviewer for ${locale}. Return corrected text only.`;
  return runPrompt({ system, user: text, onStatus });
}
