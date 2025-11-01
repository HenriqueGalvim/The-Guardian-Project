# Private Form Guardian (Chrome Extension — Built-in AI)

Sanitize and improve what you type **before sending**, fully **on-device** with Chrome’s built-in AI (Gemini Nano). Prevent accidental data exposure, fix grammar, rewrite with a professional tone, generate safe summaries, and mask sensitive items — **no server calls**, works **offline**.

> Demo video (≤3 min): _link-to-video_  
> Public repo: this repository  
> Live test: load as Unpacked in `chrome://extensions` (Developer Mode)

---

## Why
People unknowingly send personal or sensitive data through forms, email, support chats, and social platforms. Common mistakes:
- Sharing PII (email, phone, CPF/CNPJ, address, credit card, ZIP/CEP)
- Posting screenshots with private info
- Poorly written messages in professional contexts
- No “last check” before pressing **Send**

**Consequence**: data leaks, social-engineering risk, reputational damage.

---

## What it does
- **Proofread** (grammar fix, preserves paragraphs)
- **Rewrite** (formal tone)
- **Safe Summary** (concise bullets + “Sensitive info: yes/no” line)
- **PII detection** via regex + **heuristic layer** using the Prompt API with JSON `responseConstraint`
- **Masking** for email/phone/CPF/CNPJ/CEP/credit cards
- **“Sanitize Before Send” overlay** intercepts form submissions
- **Context menu**: “Sanitize selection…”
- **Diff view**: before/after highlights
- **Offline** by design (no network requests)

All heavy lifting happens **locally** using:
- Chrome **Prompt API** (Gemini Nano) with **streaming** and **chunking**
- Best-effort use of native **Proofreader/Summarizer/Rewriter** if exposed by Chrome; otherwise fallback to Prompt

---

## How it works (high level)
1. **Content script** injects a **bridge** into the page context.
2. When the user clicks **Send** (form submit), we intercept and show an overlay:
   - Review → Rewrite → Summary → Sanitize PII → Apply → Send
3. For long texts, we split into **blocks** (words) and stream results.
4. PII pipeline:
   - Deterministic regex (email, phone, CPF, CNPJ, CEP, credit card)
   - Prompt API heuristic → JSON `{ pii_types, risk }` for advisory flags (no auto-mask)
5. **No data leaves the device.** Works offline.

---

## Built-in AI usage
- **Prompt API** (`LanguageModel`) with:
  - `availability()` checks
  - `create()` session with `{ output: { language: "en" } }`
  - `prompt()` / `promptStreaming()` + `responseConstraint` for structured JSON
- Fallbacks if native APIs are not present on the user’s build.

---

## Install & Run (Dev)
1. Ensure Chrome 140+ with **Built-in AI** flags enabled (Prompt API).
2. Download the repo.
3. Go to `chrome://extensions` → enable **Developer Mode** → **Load unpacked** → select the repo folder.
4. Confirm model: `chrome://on-device-internals` → Foundational model **Ready**.
5. Test offline: turn off network; features still work.

---

## Shortcuts (popup)
- `Alt+R` Review
- `Alt+W` Rewrite (formal)
- `Alt+U` Safe Summary
- `Alt+I` Sanitize PII
- `Alt+A` Apply to field
- `Alt+C` Clear

---

## Privacy & Security
- **No network calls** for user content.
- Only local storage of minimal UI preferences (if enabled). No text persisted by default.
- See [`PRIVACY.md`](./PRIVACY.md).

---

## License
MIT — see [`LICENSE`](./LICENSE).
