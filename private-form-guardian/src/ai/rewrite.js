import { runPrompt } from './prompt.js';
export async function rewrite(text, tone = 'formal') {
  const system = `Rewrite the text with tone: ${tone}. Keep meaning.`;
  return runPrompt({ system, user: text });
}
