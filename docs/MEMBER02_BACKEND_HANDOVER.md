# Member 02 backend handover

Use [OpenAPI](openapi.json) for machine-readable types and the
[shared API contract](shared-api-contract.md) for endpoint readiness,
mode requirements, errors and model policy. Backend tests verify local
behavior with fixtures. They establish no staging URL or live five-model
connectivity. See the [release checklist](MEMBER01_RELEASE_CHECKLIST.md) for
migration order and the exact cross-member verification gates.

## Start a local instance

1. Set the variables described in the [environment template](../TrustGate-backend/.env.example)
   through a protected environment or secret store. Default browser
   origins are `http://127.0.0.1:5173` and API `http://127.0.0.1:3000`.
2. Use the distinct migration login for `npm.cmd run postgres:migrate`.
   Existing database installs should back up first. Use the separate runtime
   login for `npm.cmd run start:integrated-local`. See the
   [backend deployment guide](../TrustGate-backend/README.md) for setup,
   PostgreSQL grants, verified TLS and MFA key requirements.
3. Start `npm.cmd run vault:watch` in a separate process configured for
   the intended tenant and a real antivirus. Uploads are visible to Admin
   as pending until the scan and indexing transaction commits.
4. For integrated release verification set `TRUSTGATE_COMBINED_AI=1` on
   the API and every Vault scan or watch worker. Production integrated
   processes require this setting. Release requires working local DLP and
   Document & RAG services.
   The [model deployment instructions](../TrustGate-backend/README.md#combined-ai-inspection)
   specify endpoint versions and V4 startup. Models that are unconfigured,
   fail health checks, or expose an incompatible contract remain unavailable.

## Integration flows

| Flow | Contract and client behavior |
| --- | --- |
| Initial session | Call GET auth/me with credentials. Use the returned role and organization for UI hints only. A 401 should return the user to sign-in. |
| MFA challenge | On MFA_REQUIRED, display an OTP or recovery-code choice, then repeat the login JSON including the password and selected factor. Avoid storing the password between page loads. |
| MFA settings | GET auth/mfa/status gives the flags and remaining recovery codes. Start returns a secret and otpauth URI for the authenticator. Confirm, disable and regenerate clear the cookie. Render newly returned recovery codes once and immediately require a new sign-in. |
| Workspace | GET workspaces returns the active organization only. PATCH by slug with name and version. Use POST auth/organization for a known destination slug and destination credentials. Reload current user, history, Vault and role-dependent navigation after a successful switch. |
| Members | GET/POST workspace members is equivalent to tenant admin/users. PATCH the encoded email with the latest version. Use status=active or suspended and literal search, role and after filters. Removing access means suspension; there is no account DELETE. |
| New passwords | Admin user and workspace member forms use the deployment policy. The default minimum is 16 characters, with 4 only in the explicitly configured hackathon demo. Both have a 256 UTF-8 byte maximum. Use the server's `INVALID_CREDENTIALS_FORMAT` message for a failed create or reset and never persist the password in the browser. |
| Roles and scopes | Read roles and assign only returned permissions. Built-in roles cannot be edited. Use current versions. On 409, reload and ask the user to reconcile. A hardened scope endpoint returns 428 if a version is absent. |
| Chat history | Start each mode with mode and limit. Follow nextCursor with the same mode and limit; a null cursor ends the list. Restart pagination on auth change. Legacy callers that omit both optional fields receive only history. |
| Vault | Send multipart file, title and accessLevel. Read status from Admin listing. Archive first. Confirm irreversible deletion separately before DELETE; success is 204. Retained chat views may lose dependent turns after purge. |
| Model status | GET security/models is configuration. GET security/models/health probes every applicable stage using synthetic inputs under a shared deadline. A ready result covers contract compatibility at probe time. Do not treat it as confirmation of detection quality or staging readiness. |
| Combined risk | Render security.decision and ordered stages when present. Use individual riskScore, disposition and findings safely. REVIEW or a missing mandatory result is not authorization. On 409/503, show the server message without composing an answer locally. A V4 advisory REVIEW can appear inside overall WARN. |
| Live incidents | Use credentialed EventSource. On sign-out, tenant switch, or permanent access loss, close the stream. Reconnect sparingly and refresh auth before retrying authorization failures. |

Relative paths above start with `/api/` except process health. A version or
cursor is a server value. Do not infer one from dates or UI ordering.

## Remaining frontend blockers

- **BLOCKED** workspace creation over HTTP. Hide or disable the create
  action. A platform operator can use the migration-role CLI. Tenant Admin
  access is insufficient, and there is no global workspace discovery API.
- **IN PROGRESS** five-engine live deployment. A configured DLP or Document
  & RAG endpoint with a bad or absent response prevents protected release.
  The current Member 04 standalone gateway uses a different contract.
- **NOT IMPLEMENTED** invitations, account DELETE, cross-tenant member
  enumeration, and an MFA recovery workflow without an accepted second
  factor. Keep these controls out of the current frontend.

An authorized platform operator can provision a workspace from
`TrustGate-backend` with the migration credentials. The command prompts for
the new Admin password. Run migrations and apply the tenant runtime grants
before restarting the backend.

```powershell
node scripts/create-organization.js example_org "Example Workspace" admin@example.invalid
npm.cmd run postgres:migrate
```
