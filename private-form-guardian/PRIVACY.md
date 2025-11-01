# Privacy Policy (Local-only Processing)

Private Form Guardian processes user input **entirely on the device** using Chrome’s built-in AI (Gemini Nano). The extension:
- Does **not** send user text or images to any server.
- Does **not** collect or sell personal data.
- Does **not** use analytics or remote logging.
- Stores **no** user text by default. Only UI preferences may be stored locally (e.g., block size), if enabled.

## Data Flow
- Text selected or typed in a page is read locally by the content script solely to provide requested features (review, rewrite, summary, PII masking).
- PII detection happens with deterministic regex and an optional **heuristic** step using Chrome’s **Prompt API** — both run locally.
- When “Apply to field” is pressed, the transformed text is written back to the active input field.

## Permissions
- `activeTab`, `scripting`, `contextMenus`, `storage` are used to:
  - Access the current page to inject the minimal in-page bridge
  - Provide context-menu entry and overlay
  - Store optional settings locally

## Network Usage
- None for user content. The built-in AI model is managed by Chrome and may be downloaded/updated by Chrome itself. The extension does not control or transmit model data.

## Offline
- All features work without internet once Chrome’s model is available.

For questions or issues, please open a GitHub Issue in this repository.
