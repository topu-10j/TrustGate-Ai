> **PLAN UPDATE:** This plan predates Member 01 `feat/final-integration`. Current endpoint work and progress are recorded in `MEMBER02_FINAL_INTEGRATION_REPORT_2026-12-14.md`.

# Member 02 — Implementation Plan (Part 1: Frontend & UI/UX)

## Execution Principles
- Implement **one task at a time**, preserving existing UI theme, routes, cookie auth, and working behavior.
- Never invent API endpoints or schema fields outside `docs/shared-api-contract.md` and `contracts/*.schema.json`.
- Keep mock/fixture mode strictly isolated behind an explicit opt-in flag (`VITE_USE_MOCK_API=true`, non-production) and clearly labeled `TEST FIXTURE`.
- Verify every task with `node --test` and `vite build` before moving to the next task.

## Phased Order

### Phase 1: Contract Mock Infrastructure & Ready Chat/UI Upgrades
1. **Task 02 — Mock API Setup:** Build `src/services/mockApi.js` and `src/services/mockFixtures.js` strictly matching `docs/shared-api-contract.md` v1.0 + `contracts/model-*.schema.json` (labeled `TEST-ONLY FIXTURE`), selectable without touching production `api.js` behavior.
2. **Task 04 — General & Enterprise Chat Mode UI:** The reviewed `feat/general-chat` backend implementation (`e95eb46`) and existing Secure Chat mode selector are integrated in this isolated WIP. Enterprise keeps the legacy `{ message }` request; General sends `{ message, mode: "general" }`. The local `.env.example` enables General mode; production remains disabled until the mode-aware backend is deployed with a Gemini or OpenAI provider. The shared v1.0 contract remains Member 01-owned and unchanged.
3. **Task 03 & Task 06 — Secure Chat Upgrade & Source Citations:** Add retry on transient errors, character counter (`500` max), improved warning/blocked banners, and enhanced `sources` citation cards (`id`, `title`, plus optional contract fields only when returned).

### Phase 2: Ready Security, Admin, Export, & Dashboard Upgrades
4. **Task 24 — Incident Response Confirmation & Feedback:** Upgrade `AdminIncidents` (`src/features/incidents/` + `Dashboard.jsx`) with explicit confirmation modal before `acknowledged`/`resolved` mutations and server-confirmed status banners.
5. **Task 22 — Real-Time Monitoring Hardening:** Improve SSE reconnection/status handling in `Topbar.jsx` and audit polling diagnostics without breaking logout/unmount cleanup.
6. **Task 23 & Task 25 — Analytics & Audit Export Upgrades:** Add date-range filtering to `Analytics.jsx` and `FirewallLogs.jsx`, fix stale demo copy in `Analytics.jsx`, preserve `csvCell` formula-injection protection and `printable()` HTML escaping.

### Phase 3: Contract-Fixture Modules (Pending Backend / Model APIs)
7. **Tasks 18, 19, 20, 21 — Phishing Scanner, Five-Model Dashboard, Model Results, Combined Risk:**
   - Implement `src/services/modelApi.js` and modular `src/features/{phishing,behavioral,model-dashboard}/` components gated cleanly to contract fixtures / unavailable states when live backend proxy endpoints are absent.
   - Clearly label fixture results as simulated contract previews; never claim live ML inference until Member 01 orchestrator + Member 02 Parts 2–3 APIs are integrated.
8. **Tasks 05, 07, 08, 09 — Contract-Blocked Auth/Tenant/History Interfaces:**
   - Document exact backend prerequisites; keep `AccountScopeControls` intact for Task 07; do not fake MFA, multi-tenant switching, user role CRUD, or persistent server chat history.

### Phase 4: Security, Accessibility, Performance & Final Verification
9. **Task 26 — XSS-Safe Rendering:** Audit all renderers and add unit tests for malicious HTML/script/URL payloads.
10. **Task 27 — Responsive & Accessibility Audit Fixes:** Add `role="dialog"`/`aria-modal` and Escape handling to modals (`AdminVault.jsx`), replace native `confirm()` with accessible modal, add missing form labels (`Documents.jsx`), verify contrast/keyboard navigation.
11. **Task 28 — Performance Optimization:** Introduce `React.lazy`/`Suspense` route code-splitting in `App.jsx` and Vite/Rollup `manualChunks` to resolve the 785 kB chunk warning.
12. **Tasks 29–33 — Integration, Browser Testing, User Validation, Slides & Clean ZIP Delivery.**

## Current execution evidence and gates (2026-12-04)

- Tasks 10–17 are retained as completed; do not retrain or replace their existing artifacts without a specific defect report.
- Frontend work already present includes the Secure Chat mode selector/citations/retry/counter, incident confirmation, phishing and behavioral panels, five-model status dashboard, combined-risk unavailable state, SSE state, date filters, export safeguards, accessibility updates, route lazy loading, and vendor chunk configuration. See `MEMBER02_TASK_STATUS.md` for exact partial/completed classifications.
- Model responses are validated against the shared response shape before display. Direct model-service URLs are allowed only for loopback hosts in Vite development mode; production browser inference requires an approved backend proxy/orchestrator.
- Latest unit/contract/model evidence is recorded in `MEMBER02_TEST_REPORT.md`. Frontend tests are 44/44, General Chat + Gemini adapter tests 16/16, contract checks 14/14, and each model suite 5/5. The TypeScript parser checked 45 JS/JSX files with zero syntax parse errors. Full backend tests are 70/73 because `pg` and `busboy` are declared but could not be installed due registry DNS; frontend build remains blocked because Vite is not installed.
- Production build, browser E2E, live orchestration, actual user validation, and recorded demo remain open gates. Do not mark Tasks 28–33 complete without their required evidence.
- Tasks 05, 08, and 09 remain blocked by missing approved backend APIs; Task 07 remains partial until user/role CRUD is contracted; Task 29 remains partial until the model proxy/orchestrator is approved and verified.


## GitHub and chat-mode re-audit (2026-12-04)

The connected GitHub API verified `main` at `f8d51193...`, `feat/enterprise-backend` at the supplied contract commit `5736ee7...`, and `feat/general-chat` at `e95eb46...`. The General Chat branch supports `mode` in its backend route, but it is diverged from and not merged into observed `main`. See `docs/member02/GITHUB_AUDIT.md`.
