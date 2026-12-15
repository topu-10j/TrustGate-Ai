# TrustGate AI frontend

Install the committed frontend lockfile with `npm.cmd --prefix frontend ci`. For local development, run the approved backend according to [its setup guide](../TrustGate-backend/README.md) and start the frontend with `npm.cmd --prefix frontend run dev`. Vite listens at `http://127.0.0.1:5173` and the API defaults to `http://127.0.0.1:3000`. Keep both origins on the same hostname. Set `VITE_API_BASE_URL` before starting Vite or building for another environment.

The browser sends credentialed requests and restores the session via `GET /api/auth/me`. Sign-in supports a workspace slug and the server's authenticator or recovery-code challenge. Workspace switching requires reauthentication and replaces the current session. Account creation and password reset submit the password to the backend, which selects the deployment's password policy.

The frontend uses the approved APIs for General and Enterprise Chat, saved conversation history, the Prompt Scanner, documents and Vault administration, access management, audit logs and live incidents. General Chat requires a configured provider. Model readiness comes from backend configuration and health probes. The suite's mock data lives under `tests/`, which the frontend Docker build excludes.

Run `npm.cmd --prefix frontend test` and `npm.cmd --prefix frontend run build`. The HTTP integration test uses the approved server handlers with controlled services. See the [integration report](../docs/MEMBER02_FRONTEND_INTEGRATION_REPORT.md) for live verification and remaining gaps.

Member 02's frontend contribution came from `origin/feat/member02-final-completion` at `b5ba5a61dd92fa1f7bbd9550e1f0c73713d5120a`.
