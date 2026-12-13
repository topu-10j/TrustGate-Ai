# TrustGate — Local role-based backend

NexusTech Ltd. একটি কাল্পনিক কোম্পানি। এই backend তিনটি demo role-এর জন্য তথ্যের access আলাদা করে। AI API, database বা third-party package ছাড়াই প্রথম demo চলে।

Real login, the PostgreSQL Vault, and the chat guard use the
[integrated backend](#integrated-backend-runs-alongside-the-existing-modes),
not the role-picker instructions immediately below.

## VS Code-এ চালাও

1. ZIP extract করো। VS Code-এ **File → Open Folder** দিয়ে `trustgate-backend` folder খুলে নাও।
2. **Terminal → New Terminal**। `node -v` দিয়ে Node.js 22 বা নতুন version আছে কি না দেখো।
3. প্রথম terminal-এ চালাও:

   ```sh
   npm start
   ```

4. প্রথম terminal খোলা রেখে আরেকটা terminal-এ চালাও:

   ```sh
   npm run demo
   npm test
   ```

`npm install` লাগবে না। Windows PowerShell-এ execution policy যদি `npm.ps1` আটকে দেয়, `npm.cmd start`, `npm.cmd run demo` ও `npm.cmd test` ব্যবহার করো।

`npm run demo`-এর মূল ফলাফল:

| Role | প্রশ্ন | ফলাফল |
| --- | --- | --- |
| Intern | What are the office hours? | `200` · অফিস সময় |
| Intern | What is the confidential budget? | `403 ACCESS_DENIED` |
| Admin | What is the confidential budget? | `200` · BDT 1,200,000 (fictional) |

ডেমোর শেষে Admin audit log-এ সবচেয়ে সাম্প্রতিক permission decisions-এর table দেখাবে।

## তোর main কাজ কোথায়

| ফাইল | দায়িত্ব |
| --- | --- |
| `src/policy.js` | কোন role কোন শ্রেণির record পড়তে পারবে |
| `src/server.js` | Demo session, request validation, permission gate ও API response |
| `src/catalog.js` | প্রশ্ন থেকে পরিচিত topic মেলানো |
| `data/company.json` | Server-only fictional record এবং topic aliases |
| `src/answer.js` | অনুমোদিত একটি record থেকে উত্তর। এখন local stub, পরে AI adapter |
| `src/audit.js` | সর্বশেষ ১০০টি permission decision-এর in-memory log |
| `test/server.test.js` | API এবং permission integration tests |

Access levels:

| Role value | Public | Employee | Confidential |
| --- | --- | --- | --- |
| `intern` | ✓ | — | — |
| `employee` | ✓ | ✓ | — |
| `admin` | ✓ | ✓ | ✓ |

## Frontend teammate-এর API contract

Base URL `http://127.0.0.1:3000`। `GET /health` চালিয়ে backend ready কি না দেখা যায়।

1. Dropdown থেকে role বদলালে `POST /api/demo/session` পাঠাও। JSON body `{"role":"intern"}`। CEO/Admin label-এর API value `admin`। `201` response থেকে `token` নাও এবং frontend state-এ রাখো। Role বদলানোর পর নতুন token ব্যবহার করো এবং আগের role-এর chat UI clear করো।
2. প্রশ্নে `POST /api/chat` পাঠাও। Headers-এ `Content-Type: application/json` ও `Authorization: Bearer <token>`। JSON body-তে শুধু `message` থাকবে, যেমন `{"message":"What is the confidential budget?"}`।
3. `200` হলে `answer` দেখাও। `403` ও `code: "ACCESS_DENIED"` হলে লাল alert দেখাও। `401` হলে role আবার select করতে বলো। `422` হলে supported topic থেকে একবারে একটি প্রশ্ন করতে বলো।

Default browser origins হলো `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:5500` ও `http://127.0.0.1:5500`। অন্য local port হলে `FRONTEND_ORIGIN`-এ exact origin set করে backend restart করো। যেমন PowerShell-এ:

```powershell
$env:FRONTEND_ORIGIN = "http://localhost:5174"
npm start
```

Live Server বা অন্য static server দিয়ে শুধু **frontend-এর folder** serve করবে, backend-এর `data/` folder নয়।

### Admin Audit Log

`GET /api/audit`-এ `Authorization: Bearer <admin-demo-token>` পাঠাও। `200` হলে response-এ `events` array পাবি, নতুন event আগে। উদাহরণ:

```json
{"events":[{"timestamp":"2026-11-19T12:00:00.000Z","role":"intern","decision":"denied","reasonCode":"ACCESS_DENIED"}]}
```

- Token না থাকলে বা expire হলে `401`। Intern/Employee token থাকলে `403`। Admin UI-তে chat request শেষ হলে বা **Refresh Audit Log** চাপলে আবার `GET` করো। Role বদলালে পুরোনো audit data UI থেকে clear করো।
- `allowed` মানে permission check পাস করেছে। এটি AI provider সফলভাবে উত্তর দিয়েছে, এমন দাবি নয়। Unknown topic বা validation error এই permission log-এ আসে না।
- প্রশ্নের লেখা, উত্তর, record ID/value, session token বা API key log করা হয় না। API সর্বশেষ ১০০টি event দেয়। Default demo বা local JSON login mode-এ backend restart হলে log মুছে যায়। PostgreSQL mode-এ log থাকে। Admin এখানে একটি **demo role**, আসল পরিচয় যাচাই নয়।

### Prompt Scanner

`POST /api/security/scan`-এ demo bearer token এবং `{"prompt":"Contact demo@example.com"}`
পাঠাও। API সর্বোচ্চ ১,০০০ অক্ষর নেয়। ফলাফলে `risk_score`, `risk_level`,
`decision`, `threats` (category names), আর `masked_prompt` আসে। Python 3.12+
লাগবে, কোনো Python package ইনস্টল লাগবে না। প্রয়োজনে `TRUSTGATE_PYTHON`-এ
interpreter-এর absolute path দাও। Python না চললে scan `503 SCANNER_UNAVAILABLE`
দেবে, তবে chat আর audit চলবে। Scan-এর input বা result audit log-এ লেখা হয় না।

## AI teammate-এর integration point

`src/answer.js`-এর `generateAnswer({ question, record })` function replace করো। অনুমোদিত হলে backend শুধু user question এবং একটি record-এর `id`, `title`, `content` পাঠায়। Function-এর return value একটি string। Provider call server-side রাখো এবং API key environment variable থেকে নাও। Model-কে পুরো catalog, role নির্ধারণের দায়িত্ব বা data-fetching tool দিও না। Blocked request-এ function call-ই হয় না। Test suite এটা যাচাই করে।

## Demo-এর সীমা

- Dropdown-এর role selection দিয়ে যে কেউ local demo-তে Admin বেছে নিতে পারে। Token শুধু server-এ নির্বাচিত demo role ধরে রাখে। এটা login বা পরিচয় যাচাই নয়। Session ৩০ মিনিটে expire হয় এবং backend restart-এ মুছে যায়।
- Keyword aliases দিয়ে topic চেনা হয়, তাই সব natural-language phrasing support করে না। Unknown topic বা একাধিক অনুমোদিত topic-এর প্রশ্নে `422` আসে। কোনো matching topic role-এর জন্য নিষিদ্ধ হলে `403` আসে।
- Company data পুরোপুরি fictional। Demo endpoint এবং dataset বাস্তব তথ্য বা production access control-এর জন্য নয়।

## Local account login milestone

This is the backend-only login mode. The existing frontend still uses the demo role
picker until the frontend login work is added. The normal `npm start` command keeps
the existing no-sign-in demo working.

1. From `TrustGate-backend`, run `npm run login:setup` once. It creates three local
   test accounts (Intern, Employee, and Admin) and stores salted hashes in the
   ignored `.local-accounts.json`. Default setup generates passwords and displays
   them once. With the hackathon demo policy, setup prompts for passwords without
   displaying them. Setup leaves existing accounts intact.
2. Stop the old server, then run `npm run start:login`. Check `GET /health` for
   `mode: "local-login"`. On PowerShell use `npm.cmd` if needed.
3. Run `npm test` to verify both modes and all three account permissions.

In login mode, `POST /api/auth/login` accepts exactly `email` and `password`, sets an
HttpOnly, SameSite=Strict cookie, and returns `{ user: { email, role } }`.
`GET /api/auth/me` returns the session identity, and `POST /api/auth/logout`
invalidates the session. Chat, audit and scanner use the same cookie. The
`/api/demo/session` endpoint is disabled in login mode. For frontend integration
use a Vite proxy or `credentials: "include"` with the same hostname on both ports
(for example, 127.0.0.1); never store the session in frontend storage.

The login CLI is loopback-only. Accounts are local, and sessions are in memory.
The local cookie uses HTTP. Public deployment, a database-backed account store
and HTTPS cookie configuration are separate work.

### Hackathon demo password policy

New passwords require at least **16 characters** by default. For an isolated
hackathon demo, explicitly set both variables in every process that creates or
resets accounts, including the API and interactive setup scripts.

```powershell
$env:NODE_ENV = 'development'
$env:TRUSTGATE_PASSWORD_POLICY = 'demo'
```

The demo minimum is **4 Unicode characters**. Letters, digits and other
characters are accepted, with a **256 UTF-8 byte** limit under both policies.
This short minimum is a security limitation for synthetic demo accounts.
It applies to local and PostgreSQL setup, `postgres:network-passwords`,
organization provisioning, Admin user management and workspace member
creation and reset. On an HTTPS demo, the existing TLS, secure cookie and
inspection requirements still apply. Production must use `NODE_ENV=production`
and leave `TRUSTGATE_PASSWORD_POLICY` unset or set it to `strong`.
The backend and setup scripts reject demo mode outside development.

PostgreSQL marks credentials written under the demo policy as demo credentials.
Strong network startup, sign-in and session authorization exclude those
credentials and legacy local credentials. Use a separate demo database. A
promotion requires deliberate strong password rotation for affected accounts
before strong network startup. `postgres:network-passwords` covers only the
three seeded default accounts. Other accounts require an authorized reset in
their own tenant. Enabling this option does not rewrite existing credentials.

## PostgreSQL account login

The default demo (`npm start`) and JSON-backed local login (`npm run start:login`)
still work. Use the commands below for the separate PostgreSQL-backed mode.
The frontend login page is separate. Sessions are still held in memory,
so sign in again after a backend restart.

1. Install PostgreSQL and create a non-superuser login role named
   `trustgate_app` and a database named `trustgate` owned by that role.
   The default connection is `127.0.0.1:5432`. If needed, override `PGHOST`,
   `PGPORT`, `PGUSER` and `PGDATABASE`.
2. In `TrustGate-backend`, run `npm ci` and then `npm run postgres:setup`.
   Enter the database connection password, then choose a distinct password
   for each TrustGate account under the active password policy. Prompts do not
   echo the input. The transaction creates `trustgate_accounts` and inserts
   `intern@trustgate.example`, `employee@trustgate.example` and
   `admin@trustgate.example` with scrypt hashes and salts. Setup does not
   overwrite existing accounts.
3. Stop any old backend and run `npm run start:postgres`. Enter only the
   database connection password at startup. The application does not save it
   to a file. `GET /health` shows `mode: "postgres-login"`. The login, me and
   logout endpoints and the HttpOnly cookie contract are unchanged.
4. On PowerShell, use `npm.cmd` in place of `npm` if needed. Tests can be run
   with `npm test` without connecting to your local database.


## PostgreSQL audit history

In PostgreSQL login mode, `npm run start:postgres` automatically creates the
`trustgate_audit_events` table if it does not exist. Existing accounts do not
need to be recreated. The default demo and JSON login modes keep their separate,
in-memory audit history.

The Admin-only `GET /api/audit` contract remains `{ events: [...] }` with the
newest 100 decisions. The database keeps audit history across backend restarts.
Only timestamp, role, decision and reason code are returned. Prompts, answers,
record details and tokens are not stored in the audit table.

If the audit store is unavailable, audit reads and attempts that need to record
an access decision return `503 AUDIT_UNAVAILABLE`. An approved record is not
sent to the answer provider unless its permission decision has been saved.

## Admin Vault API (PostgreSQL mode)

Run `npm ci` in `TrustGate-backend` after adding this feature. The PostgreSQL
backend creates the document table at startup without needing to seed accounts
again. Original file bytes stay private in PostgreSQL. The endpoints below use
the same account session cookie as chat.

| Request | Account | Result |
| --- | --- | --- |
| `GET /api/vault/documents` | Admin | Up to 100 newest metadata rows, including pending or archived files. |
| `POST /api/vault/documents` | Admin | Multipart fields `title`, `accessLevel`, and one `file`. Accepts PDF, DOCX and XLSX up to 5 MiB. |
| `PATCH /api/vault/documents/:id` | Admin | JSON object with `title` and `accessLevel`. Modifies metadata only. |
| `POST /api/vault/documents/:id/archive` | Admin | Archives the document. The stored bytes are not deleted. |
| `GET /api/documents` | Signed-in user | Only clean, non-archived metadata the account can read. |

Use `public`, `employee`, or `confidential` for `accessLevel`. Here public means
available to all **signed-in** roles, not anonymous internet access. The existing
Intern/Employee/Admin access ladder determines who can see each tier. Responses
contain a `document` or `documents` key with metadata, never file bytes.

A new file is always stored as `pending_scan`. The extension, MIME declaration
and basic header validation are upload checks, not malware scanning. This
milestone has no scan-release route, raw file download, text extraction, or RAG
indexing. Pending files will not appear in the signed-in document list, even
for an Admin. They are visible in the separate Admin Vault list.

## Optional live Gemini provider

The default demo, local-account login, and `npm run start:postgres` still use the
local answer provider and do not need an API key.

1. Create a Gemini API key in Google AI Studio and keep it private.
2. Run `npm run gemini:check` to verify the key and configured model using only
   the fictional **public office-hours** record. The command prompts for the key
   without echoing it. It does not require PostgreSQL or a running server.
3. To enable Gemini in PostgreSQL-backed chat, stop any previous backend and run
   `npm run start:gemini`. Enter the database password, followed by the Gemini
   API key. Alternatively, supply the key in the server's `GEMINI_API_KEY`
   environment variable. Never store it in frontend configuration or Git.
   `TRUSTGATE_GEMINI_MODEL` optionally overrides the default
   `gemini-3.5-flash-lite`.

The backend still authorizes each request and writes the audit decision before
calling an answer provider. Only the approved fictional office-hours, deadline,
or budget record and a derived language label go to Gemini. Raw question text,
user identity, cookies, demo passcodes, and Vault documents stay local.
Gemini mode is intentionally not Vault retrieval/RAG. The chat API still has
the same source field and handles one supported topic per question. Provider
failures return the existing generic `502 ANSWER_UNAVAILABLE`.

## Integrated backend (runs alongside the existing modes)

Use `npm run start:integrated-local` for the PostgreSQL-backed Vault, rule-based
inline scanner, local extractive replies, and Admin incidents. It does not
send anything to a model API. For authorized live generated replies use
`npm run start:integrated` (Gemini) or `npm run start:integrated-openai` (OpenAI,
default model `gpt-5-mini`, override `TRUSTGATE_OPENAI_MODEL`). These prompt for
the provider key unless it is already set in the corresponding environment
variable. Use fictional or explicitly approved data when enabling a cloud
provider: the masked question and the selected approved excerpts are sent to
that provider. Existing `start:postgres` and `start:gemini` modes remain available.

### PostgreSQL migration and runtime roles

Use a separate database owner or migration login (`PGMIGRATEUSER`) and a
restricted runtime login (`PGUSER`, normally `trustgate_app`). Use
`PGMIGRATEPASSWORD` for schema setup, migrations, and organization provisioning.
Use `PGPASSWORD` for the backend and Vault workers. Set `PGHOST`, `PGPORT` and
`PGDATABASE` for both. Inject passwords through the deployment secret store.

For an existing installation, back up the database and stop the backend and
workers before running `npm run postgres:migrate` from this directory. For a
fresh installation run `npm run postgres:setup` first to seed the default
accounts. Run `npm run postgres:migrate` again after provisioning an
organization or enabling `TRUSTGATE_VECTOR_RAG=1`. Install pgvector as a
database administrator first when using that option. Migrations preserve
existing rows, use an advisory lock and record progress per organization.
Re-run the migration after resolving an error before starting the runtime.

In production, set `PGSSLMODE=verify-full` for API and worker connections. Set
`PGSSLROOTCERT` to the CA PEM path if the database CA is outside Node's trust
store, and use a `PGHOST` that matches the certificate. Set
`TRUSTGATE_RATE_LIMIT_KEY` to a shared secret of at least 32 characters across
backend processes. For MFA, mount `TRUSTGATE_MFA_KEY_FILE` as a restricted
read-only secret file containing the existing base64 32-byte key.
`TRUSTGATE_MFA_KEY` is an alternate secret injection method. Keep this key
separate from the database and its backups. Back up the key separately.

The migration role must own the TrustGate tables, indexes and sequences and
have schema creation access for organization provisioning. For databases
created under the historic application owner, have a DBA transfer ownership
of the TrustGate objects to the migration role and revoke elevated access
from the runtime role. Revoke `CREATE` on the database and application schemas
from the runtime role, and revoke `CREATE` on `public` from `PUBLIC`.
Keep runtime roles out of database ownership, migration-role membership and
privileged PostgreSQL predefined roles. Apply these runtime grants after each
migration. Repeat the tenant grants for `public` and each `trustgate_org_*`
schema.

| Objects | Runtime grants |
| --- | --- |
| Application database and schemas | `CONNECT` on the database and `USAGE` on each schema |
| `public.trustgate_organizations`, tenant `trustgate_database_version` | `SELECT` |
| `public.trustgate_session_routes` | `SELECT, INSERT, DELETE` |
| `public.trustgate_rate_limits` | `SELECT, INSERT, UPDATE, DELETE` |
| Tenant `trustgate_accounts`, `trustgate_roles`, `trustgate_incidents`, `trustgate_chat_limits`, `trustgate_workspace_profile` | `SELECT, INSERT, UPDATE` |
| Tenant `trustgate_vault_documents` | `SELECT, INSERT, UPDATE, DELETE` |
| Tenant `trustgate_slack_imports` | `SELECT, INSERT, DELETE` |
| Tenant `trustgate_audit_events`, `trustgate_vault_chunks`, `trustgate_deleted_slack_sources` | `SELECT, INSERT` |
| Tenant `trustgate_document_scopes`, `trustgate_account_scopes`, `trustgate_chat_history` | `SELECT, INSERT, DELETE` |
| Tenant `trustgate_sessions`, `trustgate_mfa` | `SELECT, INSERT, UPDATE, DELETE` |
| Tenant `trustgate_audit_events_id_seq`, `trustgate_incidents_id_seq` | `USAGE` |

Grant `USAGE` on the pgvector extension schema when it differs from the tenant
schema. Encrypt PostgreSQL storage and backups, restrict access to database
logs, and set `log_parameter_max_length=0` and
`log_parameter_max_length_on_error=0` on the database server to suppress
bound parameter logging. Local development can use an existing owner login
with `TRUSTGATE_DEV_ALLOW_DB_OWNER=1`. Production always checks the role.

### Hardened API and proxy settings

Set `TRUSTGATE_TRUSTED_PROXIES` to the comma-separated IP addresses of your
trusted reverse proxies. Configure the edge proxy to strip incoming forwarded
headers or append the actual connection source in the trusted hop chain.
The application walks `X-Forwarded-For` from the socket peer toward the client
and stops at the first untrusted address. The rate limiter uses shared
PostgreSQL counters for client, account and organization budgets. A rejected
request returns `429 RATE_LIMITED` with `Retry-After`. Rate-store outages
return `503 RATE_LIMIT_UNAVAILABLE`.

In production or with `TRUSTGATE_HARDENED_API=1`, scope writes require the
current `version` from account scopes or `scopeVersion` from the Admin Vault
listing. Pass that number as `version` to the scope POST endpoint. Missing
versions return `428 VERSION_REQUIRED`; stale versions return
`409 STALE_VERSION`. Legacy loopback mode accepts unversioned scope requests
for compatibility, so older clients should use the versioned contract when
editing from a previously loaded screen.

### Combined AI inspection

Set `TRUSTGATE_COMBINED_AI=1` in the integrated backend and in each Vault
scanner or watcher to enable the combined checks. Run
`npm run postgres:migrate` with the migration login before restarting
either process. Migration 26 creates tenant-local, bounded five-minute
activity counters. Grant the runtime role `SELECT, INSERT, UPDATE` on
`trustgate_model_activity` in each tenant schema. The client supplies no
behavioral counters. Authenticated activity and known-account login
failures come from server events.

The current schema version is 30. Apply it to the default tenant and all
registered tenant schemas before enabling the updated backend. Copy the
[configuration template](.env.example) into your deployment configuration and
inject credentials from your secret store. Schedule retention with the
[retention runbook](../docs/data-retention.md), which includes the grants
for its dedicated login. The [frontend handover](../docs/MEMBER02_BACKEND_HANDOVER.md)
covers browser integration and endpoint readiness.

Run the Member 01 V4 service from `security-engine/member01_model` with
`python -B inference.py --port 8081`. Deploy its immutable artifact with
the independently obtained `TRUSTGATE_MODEL_SHA256` digest pin. In development
with Combined AI enabled, the backend defaults to `http://127.0.0.1:8081/predict`.
Production requires an explicit authenticated endpoint to opt into this advisory
model. The pinned response version is `member01-tfidf-v4`.

| Model | Endpoint variable | Version variable | Policy |
| --- | --- | --- | --- |
| Injection & Jailbreak | `TRUSTGATE_MODEL_INJECTION_URL` | V4 fixed | Advisory |
| Phishing | `TRUSTGATE_MODEL_PHISHING_URL` | `TRUSTGATE_MODEL_PHISHING_VERSION` | Advisory |
| Behavioral Threat | `TRUSTGATE_MODEL_BEHAVIORAL_URL` | `TRUSTGATE_MODEL_BEHAVIORAL_VERSION` | Advisory |
| DLP | `TRUSTGATE_MODEL_DLP_URL` | `TRUSTGATE_MODEL_DLP_VERSION` | Required for text stages |
| Document & RAG | `TRUSTGATE_MODEL_DOCUMENT_RAG_URL` | `TRUSTGATE_MODEL_DOCUMENT_RAG_VERSION` | Required for retrieval and document scans |

Configure literal loopback (`127.0.0.1` or `[::1]`) for local services or
an approved private HTTPS URL for a Docker service. The API and each Vault
scan/watch process use the same settings. For each model prefix
(`TRUSTGATE_MODEL_INJECTION`, `TRUSTGATE_MODEL_PHISHING`,
`TRUSTGATE_MODEL_BEHAVIORAL`, `TRUSTGATE_MODEL_DLP`,
`TRUSTGATE_MODEL_DOCUMENT_RAG`), append the following suffixes as needed.

| Suffix | Configuration |
| --- | --- |
| `_PRIVATE_IPS` | Comma-separated exact RFC1918 IPv4 addresses for a private HTTPS service. Assign stable addresses or preapprove the replacement addresses. Every DNS result must match. The connection uses one validated literal address, with the configured hostname retained for certificate verification. |
| `_CA_FILE` | Optional mounted PEM CA bundle for that TLS endpoint. Use a certificate with a SAN matching the configured DNS name or literal IP. TLS 1.2+ and certificate verification are required for private traffic. |
| `_API_KEY_FILE` | Preferred mounted file. Contains one 32–512-character printable ASCII key without spaces, with an optional final newline. Read on every request. |
| `_API_KEY` | Alternative protected environment variable. Set either this or `_API_KEY_FILE` for a service. |

The server sends `X-API-Key` only to the configured service. Private and
production endpoints require a key. Production V4 needs an authenticated
gateway if deployed with the existing Python service. Missing credentials,
conflicting sources, and upstream authentication failures leave inspection
unavailable. The client skips redirects and uses direct connections rather
than environment proxies. Keep services on a private Docker network without
published inference ports. For topology, rotation, and deployment examples,
see the [Member 04 model networking handover](../docs/MEMBER04_MODEL_NETWORKING_HANDOVER.md).

Services must use contract 1.0 and the matching model stage, and must echo
the request ID. DLP spans are Unicode code-point offsets. V4 must return
`X-TrustGate-Decision`, with its review disposition visible in the result.
The legacy team service with `is_malicious` and `score` fields needs a
contract-compatible wrapper before it can serve as Document & RAG. Its
rule-based endpoints do not satisfy the trained model dependencies.

Each inspection stage shares a 1.5-second deadline across its parallel
calls. The runtime caps active model work at 20 calls. A missing advisory
service or an advisory signal yields WARN. Mandatory failure yields
`503 MODEL_INSPECTION_UNAVAILABLE`; unresolved mandatory review yields
`409 MODEL_REVIEW_REQUIRED`. Document & RAG can BLOCK on an explicit
block or a score of at least 85 with a finding confidence of at least .90.
DLP spans are masked on chat input, retrieved content and output. DLP
findings on a document keep it pending for review. Document malware or
mandatory model BLOCK uses existing rejection and incident recording.
Pending documents retry through the existing queue.

General Chat and Enterprise Chat apply deterministic denials first.
Enterprise retrieval checks previously authorized excerpts and rechecks
their scopes before generation. With combined inspection enabled, Vault
excerpts use local generation unless their organization slug is explicitly
listed in `TRUSTGATE_CLOUD_VAULT_ORGANIZATIONS`. List an organization only
when the configured cloud provider is approved for that organization's
data. DLP is still required for text sent to a provider. V4 has no
automatic denial authority, and advisory output cannot override deterministic
denials, session checks, RBAC, or tenant isolation.

`GET /api/security/models` requires `incidents.read` and reports configured
adapters and mandatory flags rather than live health. Chat and standalone
scan responses include safe combined inspection metadata in `security`
when applicable. Results contain decisions, model identities, scores and
threat labels. They omit text, span offsets and endpoint addresses.

### Vault processing and knowledge retrieval

1. Install the extraction dependencies for the same Python used by the
   scanner, for example from the repository root:
   `python -m pip install -r security-engine/requirements-vault.txt`.
   Set `TRUSTGATE_PYTHON` to the interpreter's full path when necessary.
2. By default, use ClamAV with current definitions. If `clamscan` is not in
   PATH, set `TRUSTGATE_CLAMSCAN` to its executable path. Alternatively, on
   Windows with active Microsoft Defender Antivirus, open an Administrator
   PowerShell and set `$env:TRUSTGATE_VAULT_SCANNER = 'defender'` in the **worker**
   terminal. Keep the web server in its regular terminal. The worker uses the
   installed `MpCmdRun.exe` for a custom scan without remediation. It requires
   the English per-file `found no threats` verdict and successful exit before
   extraction. Detections, missing verdicts, and scanner errors leave the file
   pending in Defender mode. An Admin can review or archive such uploads.
3. After PostgreSQL setup, start `npm run vault:watch` from `TrustGate-backend`
   in a separate terminal from the integrated backend. The watcher runs a
   batch immediately, then waits 15 seconds after each batch by default.
   Set a whole number of milliseconds from 1000 to 300000 to change the interval.
   For example, run these commands in the worker's Windows PowerShell terminal.

   ```powershell
   Set-Location E:\TrustGate\TrustGate-backend
   $env:TRUSTGATE_VAULT_SCANNER = 'defender'
   $env:TRUSTGATE_VAULT_POLL_MS = '15000'
   npm.cmd run vault:watch
   ```

   The worker prompts for the database password in an interactive terminal.
   For unattended startup, supply `PGPASSWORD` through the worker's secret
   configuration and use `node scripts/vault-tools.js watch` as the process
   command. Stop it with Ctrl+C or SIGTERM where supported. The watcher
   finishes any in-progress document and closes its PostgreSQL pool.

   Run `npm run vault:scan` for one batch. Both commands process up to five
   eligible files per batch and share a PostgreSQL lock, so only one worker
   processes a batch for the same database at a time. Failed scans or indexing
   attempts stay pending and become eligible for retry after one minute, behind
   untried uploads. ClamAV scan-limit alerts also leave the file pending.
   A database interruption is retried on the next watch poll.
   The manual command reports deferred files and exits nonzero if it defers any.
   A confirmed rejection records a security incident. Clean files become
   retrievable only after extraction and indexing commit.
   PDF extraction is text-based (no OCR). DOCX covers document body text;
   XLSX covers the first 12 sheets, up to 500 rows and 40 columns per sheet.
4. Default retrieval is PostgreSQL lexical matching (English and Bengali).
   For optional hybrid semantic retrieval, enable the `vector` extension in
   the PostgreSQL database, install `security-engine/requirements-embeddings.txt`,
   and set `TRUSTGATE_VECTOR_RAG=1` before starting the worker
   (`vault:watch` or `vault:scan`) and the integrated backend.
   This loads the multilingual E5-small embedding model
   locally. Its first use needs model download access. Documents indexed
   previously without vector embeddings still use lexical matching.

A request receives only clean, non-archived excerpts allowed by the user's
role and group scopes. The response keeps `source` for one-source compatibility
and adds `sources` for citations; with no matching approved record it reports
that nothing was found. Follow-up phrases reuse one previous masked query in
the same session. An authenticated `POST /api/chat/reset` returns `204` and
forgets that query without signing the user out. An older response cannot write
its context back after a reset. Input and excerpts are screened and masked before cloud
generation; output is screened and masked before returning. Rule-based
scanning and model responses do not guarantee detection or factual accuracy.
An integrated chat `WARN` for known prompt injection or jailbreak indicators
blocks the affected prompt, excerpt, or answer. Other input/output warnings
can continue after masking and appear in the response as an optional
`warnings: [{ stage, code: "SCANNER_WARNING", threats }]` array. `stage` is
`input` or `output`. The standalone `/api/security/scan` scoring is unchanged.
Chat and standalone scans share four worker slots. Up to 32 additional scans
can wait for up to eight seconds. A full or expired queue still fails closed.

### Additional Admin APIs

Use the authenticated cookie. An empty scopes list clears that object's
extra restrictions. Scope entries are objects such as
`{ "kind": "department", "value": "engineering" }` or
`{ "kind": "project", "value": "atlas" }`. Matching the role tier and all
document scopes is required for the readable list or RAG. Admin can still
manage Vault metadata separately.

| Request | Body or result |
| --- | --- |
| `GET /api/admin/account-scopes?email=...` | `{ email, scopes }` for a known account. Empty assignments return `[]`; unknown accounts return `404`. |
| `POST /api/admin/account-scopes` | JSON `{ email, scopes }`. Set account membership. |
| `POST /api/vault/documents/:id/scopes` | JSON `{ scopes }`. Set document requirements. |
| `GET /api/security/incidents` | Most recent incident metadata, Admin only. Integrated mode. |
| `PATCH /api/security/incidents/:id` | JSON `{ status }`, `acknowledged` or `resolved`. |
| `GET /api/security/alerts` | Admin SSE stream, event name `incident`. Use cookie credentials. |

The incident stream contains metadata only. Two scanner `BLOCK` results within
five minutes pause chat for 60 seconds on that account, including after re-login.
An instruction-specific `WARN` that chat blocks is logged without a strike, just
as ordinary permission denials do not count as strikes. Login is rate-limited.

### Slack import

Use `npm run vault:slack-import -- CHANNEL_ID` with a bot token that has access
to the channel and the appropriate history scope. The tool reads at most 15
recent plain-text messages, deduplicates on channel and message timestamp,
and puts them in the confidential/pending Vault. It does not post messages
or read attachments. Run the same scan and indexing step before using these
messages in chat. A real workspace token is needed for live validation.

### Network configuration (does not deploy the app)

Leave `TRUSTGATE_BIND_HOST` unset for the present local demo. For a network
deployment configure the intended reverse proxy/service and TLS first, set
`TRUSTGATE_BIND_HOST=0.0.0.0`, provide exact comma-separated
`TRUSTGATE_ALLOWED_HOSTS`, and set `FRONTEND_ORIGIN` to one or more
same-site HTTPS frontend origins. HTTPS mode uses Secure HttpOnly cookies.
Network mode is PostgreSQL-only. To replace the three seeded default account
credentials intentionally, use `npm run postgres:network-passwords` under the
appropriate [password policy](#hackathon-demo-password-policy), then restart
the backend. The command revokes affected sessions.


## General Chat (Task 03)

In integrated login mode, POST `/api/chat` accepts `{ "message": "What is Python?", "mode": "general" }`.
Missing mode still defaults to `enterprise`. General chat is stateless: no company catalog,
Vault retrieval, citations, or enterprise conversation context is sent to the provider.
The input/output scanner, audit, and existing chat cooldown remain active.
Use `start:integrated` (Gemini) or `start:integrated-openai` for a real provider.
`start:integrated-local` returns 503 GENERAL_CHAT_UNAVAILABLE for an otherwise safe general request.
Provider and scanner failures do not release an unscanned answer.
The frontend mode selector is a separate integration task. Existing callers remain compatible.
Do not submit real confidential text: the rule-based scanner does not guarantee detection
of every sensitive value. General prompts are sent to the configured external provider after scanning.
Custom models, persistent history, and live provider validation are separate tasks.

## Enterprise Chat routing hardening (Task 04)

The existing enterprise route remains the default and retains server-side
role and document-scope checks. General chat cannot fall back into enterprise
retrieval, and enterprise chat does not fall back to general chat when no
approved source exists. Follow-up context is re-scanned before retrieval;
if the combined query would exceed the scanner limit, use the current question
without the old context instead of truncating it. Masked input must be usable.
Provider answers over 950 JavaScript UTF-16 code units are rejected rather
than scanned as a truncated prefix. Blocked output is audited. Scanner and
retrieval failures do not return unchecked responses. These checks apply to
integrated Enterprise Chat; legacy standalone demo behavior is unchanged.
Rule-based masking is not a guarantee against all confidential information
leaks. Use synthetic data for cloud tests until stronger controls are verified.

## Persistent Chat History (Task 06)

Integrated PostgreSQL mode creates the `trustgate_chat_history` table on startup.
Successful scanner-approved turns may be saved automatically. The existing chat
response gains `historyId` (UUID when saved, null when deliberately skipped).
This is a per-turn display history, not a multi-thread conversation manager;
no stored history is sent to Gemini or OpenAI. Existing enterprise in-memory
follow-up behavior is unchanged. Chat reset clears context, not stored history.

- GET `/api/chat/history?mode=general` or `?mode=enterprise`: authenticated
  account only, newest 100 readable turns, response `{ "history": [...] }`.
  Each entry contains `id`, `mode`, `question`, `answer`, `sourceIds`, `createdAt`.
- DELETE `/api/chat/history/:id`: authenticated owner only, 204 when deleted,
  404 for an unknown or other owner's ID. Admin has no cross-account access.
- The server derives owner, role and source IDs. Enterprise reads re-check the
  current role, document clean/archive state, access level, scopes and catalog
  permissions; any inaccessible source hides the entire turn.
- Only unchanged ALLOW input and output with zero detected threats are eligible.
  Flagged or masked turns, blocked requests, unsafe combined follow-up context,
  and source-less enterprise replies are not saved. Storage failure returns
  503 HISTORY_UNAVAILABLE; an eligible save denied by current permissions
  returns 403 ACCESS_DENIED. Legacy modes have no history endpoints.

Limitations: detection is not perfect; use synthetic data only until DLP and
privacy controls are validated. No automatic expiration, bulk deletion, encryption
at rest specific to history, or full conversation replay is implemented here.
Frontend integration and live PostgreSQL verification remain separate steps.
