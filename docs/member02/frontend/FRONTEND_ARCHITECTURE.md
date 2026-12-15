# Frontend Architecture — TrustGate AI

## 1. Preserved Existing Architecture
- **Stack:** React 18 (`react`, `react-dom`, `react-router-dom` v6), Vite 6, Tailwind CSS 4, Recharts 2, Axios, Lucide React.
- **Entry & Shell:** `src/main.jsx` -> `src/App.jsx` (`AuthWorkspace` provider + `BrowserRouter`) -> `src/components/Layout.jsx` (`Sidebar` + `Topbar` + `<Outlet/>`).
- **Styling System:** CSS custom properties (`--bg`, `--sidebar`, `--panel`, `--panel-2`, `--border`, `--text`, `--muted`, `--subtle`, `--accent`, `--accent-soft`, `--input`) in `src/index.css` supporting dark and light themes, plus dedicated `.login-shell` styling on `/login`.

## 2. Incremental Target Layout

```text
frontend/src/
  components/                 # Existing shared UI shell & widgets (preserved)
  pages/                      # Existing route pages (lazy-loaded in Task 28)
  services/
    api.js                    # Existing cookie-session backend client + mock switch hook
    mockApi.js                # Task 02: Contract-compliant test-only mock handler
    mockFixtures.js           # Task 02: Labeled test-only contract fixtures
    modelApi.js               # Tasks 18–21: Contract-aligned client (fixture-gated until backend ready)
  state/
    AuthWorkspace.jsx         # Existing cookie session + audit polling context
  utils/                      # Existing pure security/validation utilities
  features/                   # Incremental feature modules used by existing pages
    chat/{components,hooks,services}/
    authentication/{components,services}/
    workspace/{components,services}/
    phishing/{components,services}/
    behavioral/{components,services}/
    model-dashboard/{components,services}/
    incidents/{components,services}/
    analytics/{components,services}/
tests/                        # Node native test runner (`node --test`) unit & security suites
```

## 3. Architectural Guardrails
1. **No duplicate components:** Reuse `PageHeader`, `SectionTitle`, `StatCard`, `StatusPill`, and existing CSS classes.
2. **Backend-authoritative security:** Client route guards (`canAccessRoute`) and UI notices never substitute for server RBAC/tenant/mode enforcement.
3. **No competing frontend risk scoring:** Combined risk display uses backend/orchestrator verdict and contract §15 bands (`0-24 LOW`, `25-49 MEDIUM`, `50-74 HIGH`, `75-100 CRITICAL`).
4. **Mock isolation:** Mock mode is strictly non-production, opt-in via environment config, and every mock/fixture output is visibly badged `TEST FIXTURE`.
