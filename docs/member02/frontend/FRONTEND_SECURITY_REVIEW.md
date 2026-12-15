# Frontend Security Review — TrustGate AI

**Baseline Date:** 2026-12-03

## 1. Verified Existing Controls
- **Session & Credential Handling:** `src/services/api.js` uses `withCredentials: true` and HttpOnly cookies; zero bearer tokens or credentials stored in `localStorage`/`sessionStorage`.
- **Route & Role Controls:** `src/utils/authUtils.js` (`canAccessRoute`) restricts `/logs`, `/analytics`, `/vault` to `admin`; `Sidebar.jsx` and `Topbar.jsx` filter navigation items by role; `AdminVault.jsx` renders an explicit access-denied panel for non-admins. Backend remains authoritative.
- **CSV Formula Injection Protection:** `src/utils/exportUtils.js` (`csvCell`) prefixes cells whose trimmed start matches `/^[=+@-]/` or leading `/^[\t\r]/` with `'` before CSV quoting (verified by tests 10–11).
- **HTML Print Escaping:** `src/utils/exportUtils.js` (`printable`) escapes `&`, `<`, `>`, `"`, `'` before writing HTML into `FirewallLogs.jsx` print popup (verified by test 12).
- **Upload Validation:** `src/utils/vaultValidation.js` enforces 5 MiB limit and PDF/DOCX/XLSX extension/MIME allowlist (verified by tests 14–16).
- **Scanner Warning Sanitization:** `src/utils/chatWarnings.js` accepts only `code === "SCANNER_WARNING"`, `stage` in `["input", "output"]`, and threat identifiers matching `/^[A-Z_]+$/` (verified by tests 8–9).
- **Stream Lifecycle:** `Topbar.jsx` closes `EventSource` on role/email change and component unmount; `AuthWorkspace.jsx` clears private audit state and `AbortController` requests on logout/401.

## 2. Security Risks & Hardening Targets for Part 1
1. **XSS & Untrusted Payload Coverage (Task 26):** No `dangerouslySetInnerHTML` exists in `src/`. As new chat, citation, phishing URL, and model explanation views are added, ensure all URLs are validated (`http:`/`https:` only, never `javascript:`/`data:`) if ever rendered as links, and add automated malicious HTML/URL payload tests.
2. **Mock Mode Isolation (Task 02):** Ensure `VITE_USE_MOCK_API` cannot accidentally mask real backend auth failures or run in production builds without explicit safeguards, and ensure fixture badges prevent mistaking test fixtures for real detections.
3. **Sensitive Incident Actions (Task 24):** Require explicit confirmation before changing incident status (`acknowledged`/`resolved`) or archiving Vault documents without native `window.confirm`.
4. **General vs Enterprise Mode Misrepresentation (Task 04):** UI must clearly indicate that `general` mode sends masked input to the configured external provider without company document access, and never imply client-side toggles guarantee server isolation.


## 3. Model Response Boundary Hardening (2026-12-04)

- `src/utils/modelResponseValidation.js` validates model response identity, schema version, allowed properties, model-specific threat categories, risk score range, confidence range, and finding span integrity before UI rendering. Behavioral findings with text spans are rejected. Backend validation remains authoritative.
- `src/utils/modelApiConfig.js` allows direct model service URLs only for loopback hosts (`localhost`, `127.0.0.1`, `[::1]`) in Vite development mode. Production builds ignore these browser-side model URLs; production inference must use an approved backend proxy/orchestrator.
- Phishing and Behavioral panels display source mode neutrally instead of mapping a transport source (`LOCAL MODEL API`) to a misleading `SAFE` status. Empty findings no longer imply a safe classification; the score and decision remain visible.
- Added automated tests for these boundaries in `tests/model-response-validation.test.js`.
