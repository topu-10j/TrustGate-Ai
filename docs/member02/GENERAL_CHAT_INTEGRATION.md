# General AI Chat — Member 02 Integration Record

**Source branch:** `feat/general-chat`  
**Source commit:** `e95eb46e1f2e4a2e7fff3bde0ee371e741954175`  
**Repository:** `topu-10j/TrustGate-Ai`  
**Local state:** integrated into the isolated Member 02 WIP copy only; no GitHub writes performed.

## Backend behavior reviewed

- Existing endpoint remains `POST /api/chat`.
- General request: `{ "message": "What is Python?", "mode": "general" }`.
- Enterprise request: `{ "message": "What is the company budget?", "mode": "enterprise" }`.
- Requests without `mode` remain compatible and default to Enterprise.
- General Chat is stateless and does not search the company catalog or PostgreSQL knowledge/RAG store. It sends only the masked question to the configured General provider.
- Both input and output are security-scanned. Non-instruction warnings are returned as `warnings`; prompt blocks return `403 PROMPT_BLOCKED`; blocked generated output returns `502 ANSWER_BLOCKED`.
- Cooldown returns `429 CHAT_COOLDOWN`.
- Missing integrated mode/provider returns `503 GENERAL_CHAT_UNAVAILABLE`; provider failures return `502 ANSWER_UNAVAILABLE`; scanner outages fail closed with `503 SCANNER_UNAVAILABLE`.
- General Chat requires PostgreSQL-backed integrated login and a configured Gemini or OpenAI provider. `npm run start:integrated` selects Gemini; `npm run start:integrated-env` loads backend-only `TrustGate-backend/.env`; `npm run start:integrated-openai` selects OpenAI. `start:integrated-local` has no General provider and correctly returns unavailable.

## Frontend behavior

- General AI and Enterprise AI selection is inside the existing Secure Chat interface; no second chatbox was created.
- Enterprise requests preserve the old `{ message }` request shape.
- General requests send `{ message, mode: "general" }` only when the local feature flag is enabled.
- User/assistant messages retain the selected mode so retries use the original mode.
- Input prompt blocks and output answer blocks are displayed as security blocks; warnings are shown inline; cooldown and provider/scanner unavailable errors are distinct.
- The local `.env.example` enables General mode for this branch-aware WIP. Production `.env.production.example` keeps it disabled until deployment and provider configuration.

## Verification

| Check | Result |
|---|---:|
| Frontend Node tests | 44/44 PASS |
| General Chat + Gemini adapter tests | 16/16 PASS |
| Full backend suite | 70/73; three failures are environment dependency issues: `pg`/`busboy` are locked but not installed because registry DNS is unavailable |
| Live Gemini provider response | Pending; backend `.env.example`, `gemini:check:general`, and `start:integrated-env` are ready, but no real API key was supplied or used |
| Production Vite build / browser E2E | Pending; Vite dependencies unavailable due registry/DNS restrictions |

`pg@8.23.1` and `busboy@1.6.0` are already present in both the backend manifest and lockfile. A clean `npm ci` could not complete because this environment cannot resolve `registry.npmjs.org` (`EAI_AGAIN`), so the actual packages are not installed here.

The upstream backend update reports 74 automated tests passed. This local rerun is separate and is not represented as 74/74: the current WIP tree reports 73 discovered tests, with 70 passing under the available dependencies.

## Ownership and GitHub boundary

- The Member 01-owned shared API contract v1.0 was not modified.
- The remote `feat/general-chat` branch and `main` were not modified.
- No commits, pushes, PRs, branch updates or uploads were performed.
