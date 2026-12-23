# Phase 2 General Chat and frontend integration

## Changes

Phase 2 branches from verified upstream `main` at `169d9c97baef8020740fa0d8f82e4cebf60986c5` in a separate Git worktree. PR #20 stays independent.

The existing Gemini and OpenAI adapters already accepted screened prompts. Staging started the integrated backend without a dedicated provider selector, and the existing command-line modes could also configure Enterprise answer providers. The backend now supports an explicit General Chat-only provider with a backend-only environment credential or mounted secret file. Startup rejects invalid selections, model names, missing or conflicting credentials, and incompatible command-line combinations. See the [staging configuration](../../deploy/STAGING.md).

The adapters use fixed upstream URLs, reject redirects, keep the existing timeout and no-store requests, and cap decoded response bodies before parsing. Upstream transport, quota and malformed-body failures use the redacted HTTP 502 answer error. A missing General provider returns HTTP 503. General Chat revalidates persistent sessions before provider egress and after processing, sends the screened current prompt only, and scans the reply before release. Enterprise routing and mandatory security model policies retain their existing configurations.

The frontend now uses mode-specific starters and reset text, an accessible transcript log and loading status, keyboard instructions and a visible focus outline, and a wrapping layout for narrow screens and long responses. The General Chat client rejects empty or citation-bearing successes. The OpenAPI operation describes General Chat's required session, empty citations and failure behavior.

## Verification

| Check | PASS | FAIL | BLOCKED |
| --- | ---: | ---: | ---: |
| Backend Node suite | 161 | 0 | 0 |
| Frontend Node suite, including frontend-to-backend API integration | 74 | 0 | 0 |
| Frontend production build | 1 | 0 | 0 |
| OpenAPI General Chat operation parsed and checked | 1 | 0 | 0 |
| Staging Compose configuration with a synthetic secret path | 1 | 0 | 0 |
| Headless Chrome smoke scenarios | 4 | 0 | 0 |
| Authenticated live Gemini or OpenAI generation | 0 | 0 | 1 |
| **Total** | **242** | **0** | **1** |

Backend and frontend suites cover session expiry, MFA, tenant switching and workspace permissions, cookie-based auth, General and Enterprise response contracts, security blocking, and history scope. Provider-specific additions cover stateless masked-question payloads, credential configuration, and generic failures for oversized, malformed and unsuccessful responses.

Chrome used the production-built TrustGate UI and backend HTTP handlers over loopback. The provider transport, authenticator, MFA verifier, scanner, and knowledge store were controlled fixtures. The smoke covered login and MFA challenge without a premature session cookie, keyboard submission at a 390-pixel viewport with no horizontal overflow, progress and rendered success, redacted provider error and retry, mode isolation and session loss before egress. An initial browser run found old messages briefly visible after a mode change. Resetting the transcript in the mode-change handler fixed it. The browser run used synthetic data and provider responses.

Run the smoke from the worktree root after installing backend and frontend dependencies. Set `TRUSTGATE_CHROME` to a Chromium executable and `TRUSTGATE_PLAYWRIGHT_MODULE` to a local `playwright-core/index.mjs` installed separately, then run `node frontend/scripts/chat-browser.mjs`. The script uses synthetic credentials and ephemeral loopback ports.

No real provider credentials were configured in this session. Live vendor acceptance remains blocked until a server-side test credential and enabled model are available in an isolated environment with mandatory production inspection. Phase 2 does not approve the experimental Phase 1 model or close live Check #27.
