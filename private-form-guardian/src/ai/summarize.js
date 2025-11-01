import { runPrompt } from './prompt.js';
export async function safeSummary(text) {
  const system = "You are a local safety summarizer. Output 3-5 bullets with key facts and sensitive-info warning if any.";
  const user = `Summarize safely:\n\n${text}`;
  return runPrompt({ system, user });
}
