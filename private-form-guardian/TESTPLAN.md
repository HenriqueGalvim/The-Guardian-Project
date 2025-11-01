# Test Plan

## A. Environment
- A1 Model Ready: `chrome://on-device-internals` → “Foundational model: Ready”
- A2 Availability: `await LanguageModel.availability({ output: { language: 'en' } })` → "available"
- A3 Offline: enable Airplane Mode → all core actions still work

## B. Core Flows
- B1 Review (short): typo-rich sentence → corrected output, no explanations
- B2 Rewrite (formal): para with slang → formal tone, same meaning
- B3 Summary (long): > 1000 words → streaming visible, final “Sensitive info: yes/no”
- B4 Chunking: 1500–2000 words → progress across blocks, no hang
- B5 Apply: result injected into Gmail/Notion/Google Form input

## C. PII & Masking
- C1 Email: `name.lastname+dev@company.com` → masked; status shows `email`
- C2 CPF: `123.456.789-00` and `12345678900` → masked; status `cpf`
- C3 CNPJ: `12.345.678/0001-00` → masked; status `cnpj`
- C4 Phone: `+55 (11) 99888-7777` → masked; status `phone`
- C5 CEP: `12345-678` → masked; status `cep`
- C6 Card: 16-digit number → masked; status `credit_card`
- C7 False positive: IPs/versions → not flagged as CPF/phone

## D. UX & Robustness
- D1 User Activation: click Review without page interaction → clear overlay prompt to activate
- D2 Timeout: extreme text size → friendly error; extension remains responsive
- D3 Provider Badge: “native” if Chrome exposes native API, else “prompt”
- D4 Shortcuts: Alt+R/W/U/I/A/C all functional

## E. Browser Integration
- E1 Context Menu: select text → “Sanitize selection…” opens popup with text prefilled
- E2 Submit Intercept: pressing Send on a form opens the overlay (“Sanitize Before Send”)

## F. Privacy
- F1 Network tab: no requests when operating
- F2 Storage: no user text persisted; only preferences (if any)
