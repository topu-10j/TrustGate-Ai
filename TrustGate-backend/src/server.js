import { isEnglishSearch } from "./search-language.js";
import { randomBytes } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { findRequestedRecords, readableCatalogIds } from "./catalog.js";
import { decodeHistoryCursor, historyContent } from "./postgres-chat-history.js";
import { canRead, hasPermission, isDemoRole, permissionNames } from "./policy.js";
import { generateAnswer as defaultAnswer } from "./answer.js";
import { createAuditLog } from "./audit.js";
import { scanPrompt as defaultScanner } from "./scanner.js";
import { hashPassword, normalizeEmail, validCredentials } from "./local-accounts.js";
import { strongPasswordPolicy, validNewPassword, passwordPolicyMessage } from "./password-policy.js";
import { AccessAdminError } from "./postgres-access-admin.js";
import { readVaultUpload, validateDocumentMetadata, VaultInputError } from "./vault-upload.js";
import { citedDocuments, fallbackGroundedAnswer, followUpQuery, groundedSources, shouldBlockChatScan, shouldWithholdDocument } from "./grounded-chat.js";
import { streamAlerts } from "./alert-stream.js";
import { normalizedScopes } from "./document-scopes.js";
import { summarizeInspection } from "./model-orchestrator.js";
import { clientAddress, httpOptions, requestGroup, securityHeaders } from "./api-security.js";
import { validIndicator } from "./security-connectors.js";

const BODY_LIMIT = 8 * 1024;
const SESSION_TTL_MS = 30 * 60 * 1000;
const SESSION_LIMIT = 300;
const SESSION_COOKIE = "trustgate_session";
const LOGIN_WINDOW_MS = 60 * 1000;
const LOGIN_ATTEMPT_LIMIT = 8;
const MAX_CONCURRENT_LOGINS = 2;
const MAX_CONCURRENT_UPLOADS = 2;
const DEMO_PATHS = ["/api/demo/session", "/api/chat", "/api/audit", "/api/security/scan"];
const LOGIN_PATHS = ["/api/auth/login", "/api/auth/me", "/api/auth/logout"];
const vaultCollection = "/api/vault/documents";
const vaultItem = /^\/api\/vault\/documents\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(\/archive|\/scopes)?$/i;
const DEFAULT_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:5500",
  "http://127.0.0.1:5500"
];

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}

async function readJson(req, ...keys) {
  const contentType = req.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new ApiError(415, "EXPECTED_JSON", "Send Content-Type: application/json.");
  }
  const tooLarge = () => new ApiError(413, "BODY_TOO_LARGE", "Request body exceeds 8 KB.");
  if (Number(req.headers["content-length"]) > BODY_LIMIT) throw tooLarge();
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw tooLarge();
    chunks.push(chunk);
  }

  let input;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must contain valid JSON.");
  }

  const required = keys.filter((key) => !key.endsWith("?"));
  const allowed = keys.map((key) => key.endsWith("?") ? key.slice(0, -1) : key);
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some((key) => !allowed.includes(key)) ||
      !required.every((key) => Object.hasOwn(input, key))) {
    throw new ApiError(400, "INVALID_REQUEST", `Expected only these fields: ${keys.join(", ")}.`);
  }
  return keys.length === 1 ? input[keys[0]] : input;
}

export function accountSessionToken(req) {
  const values = (req.headers.cookie ?? "").split(";").map((part) => part.trim())
    .filter((part) => part.startsWith(SESSION_COOKIE + "="));
  if (values.length !== 1) return undefined;
  const value = values[0].slice(SESSION_COOKIE.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
}

function sessionCookie(token, maxAge, secureCookies) {
  return `${SESSION_COOKIE}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secureCookies ? "; Secure" : ""}`;
}

function configureCors(req, res, allowedOrigins, loginMode, vaultEnabled, historyEnabled) {
  const origin = req.headers.origin;
  if (!origin && loginMode && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    let refererOrigin;
    try { if (req.headers.referer) refererOrigin = new URL(req.headers.referer).origin; } catch {}
    if (req.headers.referer ? !allowedOrigins.has(refererOrigin) : req.headers["sec-fetch-site"] === "cross-site") {
      throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "This browser origin is not allowed.");
    }
  }
  if (!origin) return;
  if (!allowedOrigins.has(origin)) {
    throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "This browser origin is not allowed.");
  }
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST" + (vaultEnabled ? ", PATCH" : "") + (historyEnabled || vaultEnabled ? ", DELETE" : "") + ", OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Last-Event-ID");
  res.setHeader("Access-Control-Expose-Headers", "Retry-After");
  if (loginMode) res.setHeader("Access-Control-Allow-Credentials", "true");
}

export function createServer({
  generateAnswer = defaultAnswer,
  generateGeneral,
  indicatorLookup,
  scanPrompt = defaultScanner,
  allowedOrigins = DEFAULT_ORIGINS,
  authenticate,
  sessionStore,
  accessAdmin,
  organization,
  organizationService,
  mfa,
  orchestrator,
  modelActivity,
  cloudVaultOrganizations = [],
  rateLimiter,
  trustedProxies = new Set(),
  hardenedScopes = false,
  accountSource = "local",
  now = Date.now,
  audit = createAuditLog(now),
  vault,
  knowledge,
  history,
  generateGrounded = ({ sources }) => fallbackGroundedAnswer(sources),
  allowedHosts = [],
  passwordPolicy = strongPasswordPolicy,
  secureCookies = false
} = {}) {
  const sessions = new Map();
  const origins = new Set(allowedOrigins);
  const hosts = new Set(allowedHosts);
  const hasKnowledge = accountSource === "postgres" && typeof authenticate === "function" && Boolean(knowledge);
  const historyEnabled = hasKnowledge && Boolean(history);
  const loginMode = typeof authenticate === "function";
  const mode = loginMode ? (accountSource === "postgres" ? "postgres-login" : "local-login") : "local-demo";
  let loginWindowStart = now();
  let loginAttempts = 0;
  const vaultEnabled = loginMode && accountSource === "postgres" && Boolean(vault);
  let activeLogins = 0;
  let activeUploads = 0;
  let activePasswordChanges = 0;
  let activeChats = 0;
  const activitySessions = new WeakMap();
  const includeCatalog = !organization || organization === "default";

  function requirePermission(session, permission) {
    if (!hasPermission(session, permission)) throw new ApiError(403, "ACCESS_DENIED", "Your role cannot perform this action.");
  }

  const validVersion = value => Number.isInteger(value) && value >= 0 && value <= 2147483647;
  const validRole = value => typeof value === "string" && /^[a-z][a-z0-9_-]{0,31}$/.test(value);
  const pageLimit = value => /^\d{1,3}$/.test(value) && Number(value) >= 1 && Number(value) <= 100 ? Number(value) : null;

  function queryParams(req, allowed) {
    const params = new URLSearchParams(req.url.split("?")[1]);
    if ([...params.keys()].some(key => !allowed.includes(key) || params.getAll(key).length !== 1)) {
      throw new ApiError(400, "INVALID_QUERY", "Unexpected or repeated query parameter.");
    }
    return params;
  }

  async function adminPassword(email, password) {
    if (!validCredentials(email, "x")) throw new ApiError(400, "INVALID_CREDENTIALS_FORMAT", "Use a valid email.");
    if (!validNewPassword(password, passwordPolicy)) throw new ApiError(400, "INVALID_CREDENTIALS_FORMAT", passwordPolicyMessage(passwordPolicy));
    if (activePasswordChanges >= 2) throw new ApiError(429, "PASSWORD_CHANGE_LIMIT", "Try again shortly.");
    activePasswordChanges++;
    try { return await hashPassword(password); }
    finally { activePasswordChanges--; }
  }

  async function adminRoute(req, res, resource, key, reset) {
    const actor = await requireSession(req);
    if (actor.role !== "admin") throw new ApiError(403, "ACCESS_DENIED", "Only an Admin can manage access.");
    if (!key && req.method === "GET") {
      if (resource === "roles") {
        return sendJson(res, 200, { roles: await accessAdmin.listRoles(), permissions: [...permissionNames].filter(name => name !== "vault.manage") });
      }
      const params = queryParams(req, ["after", "search", "role", "status", "limit"]);
      const after = params.get("after") ?? "";
      if (after && !validCredentials(after, "x")) throw new ApiError(400, "INVALID_EMAIL", "Use a valid pagination email.");
      const search = (params.get("search") ?? "").trim().toLowerCase();
      const role = params.get("role");
      const status = params.get("status");
      const limit = pageLimit(params.get("limit") ?? "100");
      if (search.length > 100 || /[\p{Cc}]/u.test(search) || (role !== null && !validRole(role)) ||
          (status !== null && !["active", "suspended"].includes(status)) || !limit) {
        throw new ApiError(400, "INVALID_QUERY", "Invalid account filters.");
      }
      const rows = await accessAdmin.listUsers(after, { search, role, active: status === null ? null : status === "active", limit: limit + 1 });
      const users = rows.slice(0, limit);
      return sendJson(res, 200, { users, nextAfter: rows.length > limit ? users.at(-1).email : null });
    }
    const create = !key && req.method === "POST";
    const edit = key && !reset && req.method === "PATCH";
    if (resource === "roles" && (create || edit)) {
      const input = await readJson(req, create ? "name" : "version", "permissions");
      const name = key ?? input.name;
      if (!validRole(name) || (edit && !validVersion(input.version)) || !Array.isArray(input.permissions) ||
          input.permissions.length > permissionNames.size ||
          input.permissions.some(permission => !permissionNames.has(permission) || permission === "vault.manage")) {
        throw new ApiError(400, "INVALID_ROLE", "Use a valid role name, version and assignable permissions.");
      }
      return sendJson(res, create ? 201 : 200, { role: await accessAdmin.saveRole(actor, name, [...new Set(input.permissions)], input.version) });
    }
    if (resource === "users" && create) {
      const input = await readJson(req, "email", "role", "password");
      const email = normalizeEmail(input.email);
      if (!validRole(input.role)) throw new ApiError(400, "INVALID_ROLE", "Use a valid role name.");
      const password = await adminPassword(email, input.password);
      return sendJson(res, 201, { user: await accessAdmin.createUser(actor, email, input.role, password) });
    }
    if (resource === "users" && (edit || (reset && req.method === "POST"))) {
      let email;
      try { email = normalizeEmail(decodeURIComponent(key)); } catch { email = ""; }
      if (!validCredentials(email, "x")) throw new ApiError(400, "INVALID_EMAIL", "Use a valid account email.");
      if (reset) {
        const { version, password } = await readJson(req, "version", "password");
        if (!validVersion(version)) throw new ApiError(400, "INVALID_VERSION", "Provide the current account version.");
        const credentials = await adminPassword(email, password);
        return sendJson(res, 200, { user: await accessAdmin.updateUser(actor, email, { version, password: credentials }, "PASSWORD_RESET") });
      }
      const { version, role, active, scopes } = await readJson(req, "version", "role?", "active?", "scopes?");
      const normalized = scopes === undefined ? undefined : normalizedScopes(scopes);
      if (!validVersion(version) || (role === undefined && active === undefined && scopes === undefined) ||
          (role !== undefined && !validRole(role)) || (active !== undefined && typeof active !== "boolean") || normalized === null) {
        throw new ApiError(400, "INVALID_ACCOUNT_UPDATE", "Provide the account version and valid changes.");
      }
      return sendJson(res, 200, { user: await accessAdmin.updateUser(actor, email, { version, role, active, scopes: normalized }) });
    }
    throw new ApiError(404, "NOT_FOUND", "API endpoint not found.");
  }

  async function useAudit(operation) {
    try {
      return await operation();
    } catch {
      throw new ApiError(503, "AUDIT_UNAVAILABLE", "The audit log is temporarily unavailable.");
    }
  }

  async function useVault(operation) {
    try {
      return await operation();
    } catch {
      throw new ApiError(503, "VAULT_UNAVAILABLE", "The document vault is temporarily unavailable.");
    }
  }

  async function useHistory(operation) {
    try { return await operation(); }
    catch { throw new ApiError(503, "HISTORY_UNAVAILABLE", "Chat history is temporarily unavailable."); }
  }

  async function saveHistory(session, mode, question, input, answer, output, { vaultIds = [], catalogIds = [], contextClean = true } = {}) {
    if (!historyEnabled || !contextClean || !historyContent(question, input) || !historyContent(answer, output)) return null;
    if (mode === "enterprise" && !vaultIds.length && !catalogIds.length) return null;
    await revalidateSession(session);
    if (!hasPermission(session, "history.read")) return null;
    const { email, role, permissions } = session;
    const id = await useHistory(() => history.save({ email, role, mode, question, answer, vaultIds, catalogIds,
      ...(permissions ? { permissions } : {}),
      allowedCatalogIds: mode === "enterprise" && includeCatalog ? readableCatalogIds(role, permissions) : [] }));
    if (!id) throw new ApiError(403, "ACCESS_DENIED", "Your account or source permissions changed.");
    return id;
  }

  // One process-local limit is sufficient for the loopback-only login milestone.
  async function limitRequest(res, group, fields) {
    let allowed;
    try { allowed = await rateLimiter({ group, organization, ...fields }); }
    catch { throw new ApiError(503, "RATE_LIMIT_UNAVAILABLE", "Request verification is temporarily unavailable."); }
    if (!allowed) {
      res.setHeader("Retry-After", "60");
      throw new ApiError(429, "RATE_LIMITED", "Too many requests. Try again shortly.");
    }
  }

  async function checkLogin(email, password, verifier = authenticate) {
    const time = now();
    if (time - loginWindowStart >= LOGIN_WINDOW_MS) {
      loginWindowStart = time;
      loginAttempts = 0;
    }
    if ((!rateLimiter && loginAttempts >= LOGIN_ATTEMPT_LIMIT) || activeLogins >= MAX_CONCURRENT_LOGINS) {
      throw new ApiError(429, "LOGIN_RATE_LIMIT", "Too many login attempts. Try again shortly.");
    }
    if (!rateLimiter) loginAttempts += 1;
    activeLogins += 1;
    try {
      return await verifier(email, password);
    } finally {
      activeLogins -= 1;
    }
  }

  async function useSessions(operation) {
    try { return await operation(); }
    catch (error) {
      if (error?.code === "SESSION_LIMIT") throw new ApiError(429, "SESSION_LIMIT", "Too many active sessions.");
      if (error?.code === "ACCOUNT_CHANGED") throw new ApiError(401, "SESSION_REQUIRED", "Sign in again.");
      throw new ApiError(503, "SESSION_STORE_UNAVAILABLE", "Sessions are temporarily unavailable.");
    }
  }

  async function issueSession(role, email, previous, version) {
    const time = now();
    const token = randomBytes(32).toString("base64url");
    const session = { role, email, expiresAt: time + SESSION_TTL_MS, chatRevision: 0 };
    if (sessionStore) {
      await useSessions(() => sessionStore.create(token, { ...session, version }, SESSION_LIMIT, previous));
      return token;
    }
    if (previous) sessions.delete(previous);
    for (const [token, session] of sessions) {
      if (session.expiresAt <= time) sessions.delete(token);
    }
    if (sessions.size >= SESSION_LIMIT) {
      throw new ApiError(429, "SESSION_LIMIT", "Too many active sessions.");
    }
    sessions.set(token, { ...session, token });
    return token;
  }

  async function getSession(token) {
    if (!token) return;
    const session = sessionStore ? await useSessions(() => sessionStore.get(token)) : sessions.get(token);
    if (!session || session.expiresAt <= now()) {
      if (!sessionStore) sessions.delete(token);
      return;
    }
    return sessionStore ? { ...session, token } : session;
  }

  async function revalidateSession(session) {
    const latest = await getSession(session.token);
    if (!latest || latest.email !== session.email || latest.role !== session.role || latest.version !== session.version) {
      throw new ApiError(401, "SESSION_REQUIRED", "Sign in to start a session.");
    }
  }

  async function requireSession(req) {
    const token = loginMode
      ? accountSessionToken(req)
      : /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization ?? "")?.[1];
    const session = await getSession(token);
    if (!session) {
      throw new ApiError(401, "SESSION_REQUIRED", loginMode
        ? "Sign in to start a session."
        : "Select a demo role to start a new session.");
    }
    if (orchestrator && session.email && !activitySessions.has(req)) {
      activitySessions.set(req, session);
      await recordActivity(session.email, "requests_5m");
    }
    return session;
  }

  async function recordActivity(email, field, amount = 1) {
    if (orchestrator && modelActivity) await modelActivity.record(email, field, amount).catch(() => {});
  }

  async function inspectModels(stage, input, trail, session) {
    if (!orchestrator) return input.text;
    const result = await orchestrator.inspect(stage, input);
    const { text, ...safe } = result;
    trail.push(safe);
    const denied = ["BLOCK", "REVIEW"].includes(result.decision);
    if (result.decision !== "ALLOW") {
      await useAudit(() => audit.record({ role: session.role, decision: denied ? "denied" : "allowed",
        reasonCode: `MODEL_${stage.toUpperCase()}_${result.decision}` }));
    }
    if (result.decision === "BLOCK" && hasKnowledge) {
      await useVault(() => knowledge.recordIncident({ role: session.role, type: "PROMPT_BLOCKED", severity: "high" }));
    }
    if (denied) {
      const error = result.reason === "MANDATORY_UNAVAILABLE"
        ? new ApiError(503, "MODEL_INSPECTION_UNAVAILABLE", "Required security inspection is unavailable.")
        : result.decision === "REVIEW"
          ? new ApiError(409, "MODEL_REVIEW_REQUIRED", "Required security inspection could not clear this content.")
          : new ApiError(stage === "output" ? 502 : 403, "MODEL_BLOCKED", "Security inspection blocked this content.");
      error.security = summarizeInspection(trail);
      throw error;
    }
    return text;
  }

  async function inspectBehavior(session, trail) {
    if (!orchestrator) return;
    const features = await modelActivity?.features(session.email).catch(() => undefined);
    await inspectModels("behavior", { features }, trail, session);
  }

  async function verifyMfa(service, account, input, action) {
    if (!service) return {};
    if (input.otp !== undefined && input.recoveryCode !== undefined) {
      throw new ApiError(400, "INVALID_MFA_INPUT", "Provide one verification code.");
    }
    let result;
    try { result = await (action === "start" ? service.start(account) : service.verify(account, input, action)); }
    catch { throw new ApiError(503, "MFA_UNAVAILABLE", "Multi-factor verification is temporarily unavailable."); }
    const { status, ...payload } = result;
    if (status === "ok") return payload;
    if (status === "required") throw new ApiError(401, "MFA_REQUIRED", "Enter an authenticator or recovery code.");
    if (status === "limited") throw new ApiError(429, "MFA_RATE_LIMIT", "Try verification again shortly.");
    if (status === "conflict") throw new ApiError(409, "MFA_ALREADY_ENABLED", "Multi-factor authentication is already enabled.");
    if (status === "unavailable") throw new ApiError(503, "MFA_UNAVAILABLE", "Multi-factor verification is temporarily unavailable.");
    throw new ApiError(401, "INVALID_MFA", "Multi-factor verification failed.");
  }

  async function scanOrThrow(text) {
    try { return await scanPrompt(text); }
    catch { throw new ApiError(503, "SCANNER_UNAVAILABLE", "The scanner is temporarily unavailable."); }
  }

  // General chat is stateless and never queries the company catalog or RAG store.
  // Authentication, cooldown, and security-event persistence remain mandatory.
  async function generalChat(res, session, question) {
    const { role, email } = session;
    const warnings = [];
    const trail = [];
    const addWarning = (stage, scan) => {
      if (scan.decision === "WARN") warnings.push({ stage, code: "SCANNER_WARNING", threats: scan.threats ?? [] });
    };
    if (await useVault(() => knowledge.isChatPaused(email, now()))) {
      throw new ApiError(429, "CHAT_COOLDOWN", "Chat is temporarily paused for this session.");
    }
    let input = await scanOrThrow(question);
    if (shouldBlockChatScan(input)) {
      await useAudit(() => audit.record({ role, decision: "denied", reasonCode: "PROMPT_BLOCKED" }));
      if (input.decision === "BLOCK") {
        await useVault(() => knowledge.recordPromptBlock({ email, role, time: now() }));
      } else {
        await useVault(() => knowledge.recordIncident({ role, type: "PROMPT_BLOCKED", severity: "medium" }));
      }
      throw new ApiError(403, "PROMPT_BLOCKED", "The prompt was blocked by the security scanner.");
    }
    addWarning("input", input);
    if (typeof input.masked_prompt !== "string" || !input.masked_prompt.trim() || input.masked_prompt.length > 1000) {
      throw new ApiError(503, "SCANNER_UNAVAILABLE", "The scanner did not return a usable result.");
    }
    if (orchestrator) {
      await inspectBehavior(session, trail);
      input = { ...input, masked_prompt: await inspectModels("input", { text: input.masked_prompt }, trail, session) };
    }
    if (typeof generateGeneral !== "function") {
      throw new ApiError(503, "GENERAL_CHAT_UNAVAILABLE", "General chat requires a configured AI provider.");
    }
    await useAudit(() => audit.record({ role, decision: "allowed", reasonCode: "ACCESS_ALLOWED" }));
    let answer;
    if (sessionStore) await revalidateSession(session);
    try {
      answer = await generateGeneral({ question: input.masked_prompt.trim() });
      // Reject rather than releasing any unscanned tail of a long answer.
      if (typeof answer !== "string" || !answer.trim() || answer.length > 950) throw new Error("Invalid answer");
    } catch {
      throw new ApiError(502, "ANSWER_UNAVAILABLE", "The answer service is unavailable.");
    }
    let output = await scanOrThrow(answer);
    if (shouldBlockChatScan(output)) {
      await useAudit(() => audit.record({ role, decision: "denied", reasonCode: "ANSWER_BLOCKED" }));
      throw new ApiError(502, "ANSWER_BLOCKED", "The answer was blocked by the security scanner.");
    }
    if (typeof output.masked_prompt !== "string" || !output.masked_prompt.trim()) {
      throw new ApiError(503, "SCANNER_UNAVAILABLE", "The scanner did not return a usable result.");
    }
    addWarning("output", output);
    if (orchestrator) output = { ...output, masked_prompt: await inspectModels("output", { text: output.masked_prompt }, trail, session) };
    const historyId = await saveHistory(session, "general", question, input, answer, output);
    if (sessionStore) await revalidateSession(session);
    const body = { answer: output.masked_prompt, source: null, sources: [], ...(historyEnabled ? { historyId } : {}),
      ...(orchestrator ? { security: summarizeInspection(trail) } : {}) };
    return sendJson(res, 200, warnings.length ? { ...body, warnings } : body);
  }

  async function integratedChat(res, session, question, matches, chatRevision, previousQuestion) {
    const { role } = session;
    const warnings = [];
    const trail = [];
    const addWarning = (stage, scan) => {
      if (scan.decision === "WARN") {
        warnings.push({ stage, code: "SCANNER_WARNING", threats: scan.threats ?? [] });
      }
    };
    const reply = (body) => {
      const payload = { ...(historyEnabled ? { historyId: null } : {}), ...body,
        ...(orchestrator ? { security: summarizeInspection(trail) } : {}) };
      return sendJson(res, 200, warnings.length ? { ...payload, warnings } : payload);
    };
    if (await useVault(() => knowledge.isChatPaused(session.email, now()))) {
      throw new ApiError(429, "CHAT_COOLDOWN", "Chat is temporarily paused for this session.");
    }
    let input = await scanOrThrow(question);
    if (shouldBlockChatScan(input)) {
      await useAudit(() => audit.record({ role, decision: "denied", reasonCode: "PROMPT_BLOCKED" }));
      if (input.decision === "BLOCK") {
        await useVault(() => knowledge.recordPromptBlock({ email: session.email, role, time: now() }));
      } else {
        await useVault(() => knowledge.recordIncident({ role, type: "PROMPT_BLOCKED", severity: "medium" }));
      }
      throw new ApiError(403, "PROMPT_BLOCKED", "The prompt was blocked by the security scanner.");
    }
    addWarning("input", input);

    const usableMasked = (scan) => {
      if (typeof scan.masked_prompt !== "string" || !scan.masked_prompt.trim() || scan.masked_prompt.length > 1000) {
        throw new ApiError(503, "SCANNER_UNAVAILABLE", "The scanner did not return a usable result.");
      }
      return scan.masked_prompt.trim();
    };
    if (!isEnglishSearch(question)) {
      await useAudit(() => audit.record({
        role,
        decision: "denied",
        reasonCode: "LANGUAGE_NOT_SUPPORTED"
      }));

      throw new ApiError(
        400,
        "LANGUAGE_NOT_SUPPORTED",
        "Enterprise search supports English only."
      );
    }

    if (orchestrator) {
      await inspectBehavior(session, trail);
      input = { ...input, masked_prompt: await inspectModels("input", { text: usableMasked(input) }, trail, session) };
    }
    const masked = usableMasked(input);
    const bengali = /[\u0980-\u09FF]/u.test(masked);
    if (/^(?:hi|hello|hey|হ্যালো|সালাম)[!.?]*$/iu.test(masked)) {
      const answer = bengali ? "হ্যালো! অনুমোদিত কোম্পানির তথ্য নিয়ে প্রশ্ন করো।" :
        "Hi! Ask me about company information you are allowed to access.";
      return reply({ answer, source: null, sources: [] });
    }
    let lookup = followUpQuery(masked, previousQuestion);
    let contextClean = true;
    if (lookup !== masked) {
      const contextScan = await scanOrThrow(lookup);
      if (shouldBlockChatScan(contextScan)) {
        await useAudit(() => audit.record({ role, decision: "denied", reasonCode: "PROMPT_BLOCKED" }));
        if (contextScan.decision === "BLOCK") {
          await useVault(() => knowledge.recordPromptBlock({ email: session.email, role, time: now() }));
        } else {
          await useVault(() => knowledge.recordIncident({ role, type: "PROMPT_BLOCKED", severity: "medium" }));
        }
        throw new ApiError(403, "PROMPT_BLOCKED", "The prompt was blocked by the security scanner.");
      }
      addWarning("input", contextScan);
      contextClean = Boolean(historyContent(lookup, contextScan));
      lookup = usableMasked(contextScan);
      if (orchestrator) {
        const checked = await inspectModels("input", { text: lookup }, trail, session);
        contextClean &&= checked === lookup;
        lookup = checked;
      }
      if (includeCatalog && findRequestedRecords(lookup).some(({ access }) => !canRead(role, access, session.permissions))) {
        await useAudit(() => audit.record({ role, decision: "denied", reasonCode: "ACCESS_DENIED" }));
        throw new ApiError(403, "ACCESS_DENIED", "Your demo role cannot access the requested information.");
      }
    }
    const rows = await useVault(() => knowledge.search(lookup, role, session.email, session.permissions));
    let sources;
    try { sources = await groundedSources(rows, scanPrompt); }
    catch { throw new ApiError(503, "SCANNER_UNAVAILABLE", "The scanner is temporarily unavailable."); }
    if (orchestrator) {
      const checked = [];
      for (const source of sources) {
        const text = await inspectModels("retrieval", { text: source.title + "\n" + source.text }, trail, session);
        const separator = text.indexOf("\n");
        checked.push({ ...source, title: text.slice(0, separator), text: text.slice(separator + 1) });
      }
      sources = checked;
      if (sources.length) await recordActivity(session.email, "documents_accessed_5m", citedDocuments(sources).length);
      if (!sources.length && matches.length) {
        const checkedMatches = [];
        for (const match of matches) {
          const scanned = await scanOrThrow(match.title + "\n" + match.content);
          if (shouldWithholdDocument(scanned)) throw new ApiError(403, "PROMPT_BLOCKED", "The source was blocked by the security scanner.");
          const text = await inspectModels("retrieval", { text: usableMasked(scanned) }, trail, session);
          const separator = text.indexOf("\n");
          if (separator < 0) throw new ApiError(503, "SCANNER_UNAVAILABLE", "The source scan did not return a usable result.");
          checkedMatches.push({ ...match, title: text.slice(0, separator), content: text.slice(separator + 1) });
        }
        matches = checkedMatches;
      }
    }
    if (!sources.length && !matches.length) {
      const answer = bengali ? "এই প্রশ্নের জন্য কোনো অনুমোদিত কোম্পানি তথ্য পাওয়া যায়নি।" :
        "No approved company source was found for this question.";
      return reply({ answer, source: null, sources: [] });
    }
    await useAudit(() => audit.record({ role, decision: "allowed", reasonCode: "ACCESS_ALLOWED" }));

    let answer;
    let citations;
    if (orchestrator && sessionStore) await revalidateSession(session);
    if (orchestrator && sources.length && !await useVault(() =>
      knowledge.sourcesReadable(citedDocuments(sources).map(source => source.id), role, session.email, session.permissions))) {
      throw new ApiError(403, "ACCESS_DENIED", "Document permissions changed.");
    }
    try {
      if (sources.length) {
        citations = citedDocuments(sources);
        answer = orchestrator && !cloudVaultOrganizations.includes(organization)
          ? fallbackGroundedAnswer(sources) : await generateGrounded({ question: lookup, sources });
      } else {
        citations = matches.map(({ id, title }) => ({ id, title }));
        if (matches.length === 1) {
          const { id, title, content } = matches[0];
          answer = await generateAnswer({ question: masked, record: { id, title, content } });
        } else {
          answer = matches.map(({ content }) => content).join("\n");
        }
      }
      if (typeof answer !== "string" || !answer.trim() || answer.length > 950) throw new Error("Invalid answer");
    } catch {
      throw new ApiError(502, "ANSWER_UNAVAILABLE", "The answer service is unavailable.");
    }
    let output = await scanOrThrow(answer);
    if (shouldBlockChatScan(output)) {
      await useAudit(() => audit.record({ role, decision: "denied", reasonCode: "ANSWER_BLOCKED" }));
      throw new ApiError(502, "ANSWER_BLOCKED", "The answer was blocked by the security scanner.");
    }
    usableMasked(output);
    addWarning("output", output);
    if (orchestrator) output = { ...output, masked_prompt: await inspectModels("output", { text: output.masked_prompt }, trail, session) };
    const ids = citations.map(({ id }) => id);
    const historyId = await saveHistory(session, "enterprise", question, input, answer, output, {
      vaultIds: sources.length ? ids : [], catalogIds: sources.length ? [] : ids, contextClean
    });
    if (sessionStore) {
      await useSessions(() => sessionStore.update(session.token, { ...session, lastQuestion: lookup }, chatRevision));
      await revalidateSession(session);
    } else if (session.chatRevision === chatRevision) session.lastQuestion = lookup;
    return reply({ answer: output.masked_prompt, source: citations[0], sources: citations,
      ...(historyEnabled ? { historyId } : {}) });
  }

  return createHttpServer(httpOptions, async (req, res) => {
    securityHeaders(res, secureCookies);
    let processingChat = false;

    try {
      // The supplied CLI listens on loopback. Reject unexpected Host headers as well.
      const host = (req.headers.host ?? "").toLowerCase();
      if (hosts.size ? !hosts.has(host) : !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
        throw new ApiError(400, "INVALID_HOST", "This host is not allowed.");
      }
      configureCors(req, res, origins, loginMode, vaultEnabled, historyEnabled);
      const path = req.url.split("?")[0];
      const modelConfigurationPath = hasKnowledge && ["/api/security/models", "/api/security/models/health"].includes(path);
      const workspaceMatch = organization && accessAdmin &&
        /^\/api\/workspaces(?:\/([a-z][a-z0-9_]{0,29})(?:\/(members)(?:\/([^/]+)(\/password-reset)?)?)?)?$/.exec(path);
      const group = requestGroup(req.method, path);
      if (rateLimiter && group) {
        await limitRequest(res, group, { client: clientAddress(req, trustedProxies) });
        if (group !== "login" && path !== "/api/auth/logout") {
          const session = await getSession(accountSessionToken(req));
          if (session?.email) await limitRequest(res, group, { account: session.email });
        }
      }
      const mfaAction = mfa && /^\/api\/auth\/mfa\/(start|confirm|disable|status|recovery-codes)$/.exec(path)?.[1];
      const switchPath = organizationService && path === "/api/auth/organization";
      if (mfaAction || switchPath || (mfa && path === "/api/auth/login")) res.setHeader("Cache-Control", "no-store");
      const adminMatch = accessAdmin && /^\/api\/admin\/(users|roles)(?:\/([^/]+)(\/password-reset)?)?$/.exec(path);
      const vaultMatch = vaultEnabled ? vaultItem.exec(path) : null;
      const isVaultPath = vaultEnabled && (path === vaultCollection || path === "/api/documents" || path === "/api/admin/account-scopes" || Boolean(vaultMatch));

      const incidentMatch = hasKnowledge ? /^\/api\/security\/incidents\/(\d{1,18})$/.exec(path) : null;
      const incidentPath = hasKnowledge && (path === "/api/security/incidents" ||
        path === "/api/security/alerts" || path === "/api/security/indicators/check" || Boolean(incidentMatch));
      const supportedPaths = loginMode
        ? [...DEMO_PATHS.filter((route) => route !== "/api/demo/session"), ...LOGIN_PATHS]
        : DEMO_PATHS;
      const chatResetPath = hasKnowledge && path === "/api/chat/reset";
      const historyMatch = historyEnabled ? /^\/api\/chat\/history\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.exec(path) : null;
      const historyPath = historyEnabled && (path === "/api/chat/history" || Boolean(historyMatch));
      if (req.method === "OPTIONS" && (supportedPaths.includes(path) || isVaultPath || incidentPath || chatResetPath || historyPath || adminMatch || mfaAction || switchPath || modelConfigurationPath || workspaceMatch)) {
        res.writeHead(204);
        return res.end();
      }

      if (req.method === "GET" && path === "/health") {
        return sendJson(res, 200, { ok: true, mode });
      }
      if (hasKnowledge && req.method === "POST" && path === "/api/security/indicators/check") {
        const session = await requireSession(req);
        requirePermission(session, "incidents.read");
        const value = await readJson(req, "value");
        if (!validIndicator(value)) throw new ApiError(400, "INVALID_INDICATOR", "Provide a supported URL, domain or IPv4 indicator.");
        if (!indicatorLookup) throw new ApiError(503, "THREAT_INTEL_UNAVAILABLE", "Threat Intelligence is unavailable.");
        let result;
        try { result = await indicatorLookup(value); }
        catch { throw new ApiError(503, "THREAT_INTEL_UNAVAILABLE", "Threat Intelligence is unavailable."); }
        await revalidateSession(session);
        if (result.matched) await useVault(() => knowledge.recordIncident({
          type: "THREAT_INDICATOR_MATCH", severity: "high", role: session.role
        }));
        await useAudit(() => audit.record({ role: session.role, decision: result.matched ? "denied" : "allowed",
          reasonCode: result.matched ? "THREAT_INDICATOR_MATCH" : "THREAT_INDICATOR_CHECKED" }));
        return sendJson(res, 200, result);
      }
      if (req.method === "GET" && modelConfigurationPath) {
        requirePermission(await requireSession(req), "incidents.read");
        if (path.endsWith("/health")) {
          return sendJson(res, 200, { enabled: Boolean(orchestrator), models: orchestrator ? await orchestrator.health() : [] });
        }
        return sendJson(res, 200, { models: orchestrator?.configuration() ?? [] });
      }
      if (adminMatch) return await adminRoute(req, res, ...adminMatch.slice(1));
      if (workspaceMatch) {
        const actor = await requireSession(req);
        const [, slug, members, key, reset] = workspaceMatch;
        if (slug && slug !== organization) throw new ApiError(404, "NOT_FOUND", "API endpoint not found.");
        if (members) return await adminRoute(req, res, "users", key, reset);
        if (req.method === "GET" && !slug) {
          const workspace = await accessAdmin.workspace(organization);
          return sendJson(res, 200, { workspaces: workspace ? [workspace] : [] });
        }
        if (req.method === "PATCH" && slug) {
          if (actor.role !== "admin") throw new ApiError(403, "ACCESS_DENIED", "Only an Admin can update this workspace.");
          const { name, version } = await readJson(req, "name", "version");
          if (typeof name !== "string" || !name.trim() || name.trim().length > 100 || /\p{Cc}/u.test(name) || !validVersion(version)) {
            throw new ApiError(400, "INVALID_WORKSPACE", "Provide a workspace name and current version.");
          }
          return sendJson(res, 200, { workspace: await accessAdmin.updateWorkspace(actor, organization, { name: name.trim(), version }) });
        }
        throw new ApiError(404, "NOT_FOUND", "API endpoint not found.");
      }

      if (mfaAction === "status" && req.method === "GET") {
        const session = await requireSession(req);
        const status = await mfa.status(session.email).catch(() => {
          throw new ApiError(503, "MFA_UNAVAILABLE", "Multi-factor verification is temporarily unavailable.");
        });
        return sendJson(res, 200, status);
      }
      if (mfaAction && mfaAction !== "status" && req.method === "POST") {
        const session = await requireSession(req);
        const input = mfaAction === "start" ? { password: await readJson(req, "password") }
          : mfaAction === "recovery-codes" ? await readJson(req, "password", "otp")
            : await readJson(req, "password", "otp?", "recoveryCode?");
        const account = validCredentials(session.email, input.password) && await checkLogin(session.email, input.password);
        if (!account || account.version !== session.version) throw new ApiError(401, "INVALID_CREDENTIALS", "Reauthentication failed.");
        if (mfaAction === "confirm" && input.recoveryCode !== undefined) throw new ApiError(400, "INVALID_MFA_INPUT", "Use an authenticator code.");
        const payload = await verifyMfa(mfa, account, input, mfaAction === "recovery-codes" ? "regenerate" : mfaAction);
        if (mfaAction !== "start") res.setHeader("Set-Cookie", sessionCookie("", 0, secureCookies));
        return sendJson(res, 200, payload);
      }

      if (switchPath && req.method === "POST") {
        const current = await requireSession(req);
        const input = await readJson(req, "organization", "password", "otp?", "recoveryCode?");
        const target = organizationService(input.organization);
        if (rateLimiter && target && input.organization !== organization) {
          await limitRequest(res, "mfa", { account: current.email, organization: input.organization });
        }
        const account = target && validCredentials(current.email, input.password) &&
          await checkLogin(current.email, input.password, target.authenticate);
        if (!account) throw new ApiError(403, "ACCESS_DENIED", "Organization membership could not be verified.");
        await verifyMfa(target.mfa, account, input, "login");
        await revalidateSession(current);
        const token = randomBytes(32).toString("base64url");
        await useSessions(() => target.sessionStore.create(token,
          { ...account, expiresAt: now() + SESSION_TTL_MS, chatRevision: 0 }, SESSION_LIMIT, undefined,
          { organization, token: current.token, email: current.email, version: current.version }));
        res.setHeader("Set-Cookie", sessionCookie(token, SESSION_TTL_MS / 1000, secureCookies));
        return sendJson(res, 200, { user: { email: account.email, role: account.role }, organization: input.organization });
      }

      if (loginMode && req.method === "POST" && path === "/api/auth/login") {
        const input = await readJson(req, "email", "password", ...(mfa ? ["otp?", "recoveryCode?"] : []));
        const email = normalizeEmail(input.email);
        if (!validCredentials(email, input.password)) {
          throw new ApiError(400, "INVALID_CREDENTIALS_FORMAT", "Enter a valid email and password.");
        }
        if (rateLimiter) await limitRequest(res, "login", { account: email });
        const account = await checkLogin(email, input.password);
        if (!account) {
          await recordActivity(email, "failed_logins_5m");
          throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
        }
        try { await verifyMfa(mfa, account, input, "login"); }
        catch (error) {
          if (error.code === "INVALID_MFA") await recordActivity(email, "failed_logins_5m");
          throw error;
        }
        const previous = accountSessionToken(req);
        const token = await issueSession(account.role, account.email, previous, account.version);
        res.setHeader("Set-Cookie", sessionCookie(token, SESSION_TTL_MS / 1000, secureCookies));
        return sendJson(res, 200, { user: { email: account.email, role: account.role }, ...(organization ? { organization } : {}) });
      }

      if (loginMode && req.method === "GET" && path === "/api/auth/me") {
        const { email, role } = await requireSession(req);
        return sendJson(res, 200, { user: { email, role }, ...(organization ? { organization } : {}) });
      }

      if (loginMode && req.method === "POST" && path === "/api/auth/logout") {
        const token = accountSessionToken(req);
        if (token && sessionStore) await useSessions(() => sessionStore.delete(token));
        else if (token) sessions.delete(token);
        res.setHeader("Set-Cookie", sessionCookie("", 0, secureCookies));
        res.writeHead(204);
        return res.end();
      }

      if (historyPath) {
        const session = await requireSession(req);
        const { email, role, permissions } = session;
        requirePermission(session, req.method === "DELETE" ? "history.delete" : "history.read");
        if (req.method === "GET" && !historyMatch) {
          const params = queryParams(req, ["mode", "limit", "cursor"]);
          const modes = params.getAll("mode");
          if (modes.length !== 1 || !["general", "enterprise"].includes(modes[0])) {
            throw new ApiError(400, "INVALID_CHAT_MODE", "Use one general or enterprise mode.");
          }
          const chatMode = modes[0];
          let page;
          if (params.has("cursor") || params.has("limit")) {
            const cursor = params.has("cursor") ? decodeHistoryCursor(params.get("cursor")) : null;
            const limit = pageLimit(params.get("limit") ?? "25");
            if ((params.has("cursor") && !cursor) || !limit) throw new ApiError(400, "INVALID_CURSOR", "Use a valid cursor and page limit.");
            page = { cursor, limit };
          }
          const entries = await useHistory(() => history.list({ email, role, mode: chatMode,
            ...(page ? { page } : {}),
            ...(permissions ? { permissions } : {}),
            allowedCatalogIds: chatMode === "enterprise" && includeCatalog ? readableCatalogIds(role, permissions) : [] }));
          if (accessAdmin) await revalidateSession(session);
          return sendJson(res, 200, page ? entries : { history: entries });
        }
        if (req.method === "DELETE" && historyMatch) {
          if (!await useHistory(() => history.remove(email, historyMatch[1]))) {
            throw new ApiError(404, "HISTORY_NOT_FOUND", "History entry not found.");
          }
          res.writeHead(204);
          return res.end();
        }
        throw new ApiError(404, "NOT_FOUND", "API endpoint not found.");
      }

      if (incidentPath) {
        const current = await requireSession(req);
        requirePermission(current, req.method === "PATCH" ? "incidents.update" : "incidents.read");
        if (req.method === "GET" && path === "/api/security/incidents") {
          return sendJson(res, 200, { incidents: await useVault(() => knowledge.listIncidents()) });
        }
        if (req.method === "GET" && path === "/api/security/alerts") {
          const token = accountSessionToken(req);
          if (!streamAlerts(req, res, knowledge, async () => {
            const latest = await getSession(token);
            return latest && hasPermission(latest, "incidents.read");
          })) {
            throw new ApiError(429, "ALERT_STREAM_LIMIT", "Too many open alert streams.");
          }
          return;
        }
        if (req.method === "PATCH" && incidentMatch) {
          const status = await readJson(req, "status");
          if (!["acknowledged", "resolved"].includes(status)) {
            throw new ApiError(400, "INVALID_INCIDENT_STATUS", "Use acknowledged or resolved.");
          }
          const incident = await useVault(() => knowledge.updateIncident(incidentMatch[1], status));
          if (!incident) throw new ApiError(404, "INCIDENT_NOT_FOUND", "Incident not found.");
          return sendJson(res, 200, { incident });
        }
        throw new ApiError(404, "NOT_FOUND", "API endpoint not found.");
      }

      if (isVaultPath) {
        const session = await requireSession(req);
        const { role, email, permissions } = session;
        if (path === "/api/documents" && req.method === "GET") {
          requirePermission(session, "vault.read");
          const documents = await useVault(() => vault.listReadable(role, email, permissions));
          if (accessAdmin) await revalidateSession(session);
          return sendJson(res, 200, { documents });
        }
        if (role !== "admin") {
          throw new ApiError(403, "ACCESS_DENIED", "Only an Admin can manage the document vault.");
        }
        requirePermission(session, "vault.manage");
        if (path === vaultCollection && req.method === "GET") {
          return sendJson(res, 200, { documents: await useVault(() => vault.listAdmin(Boolean(accessAdmin))) });
        }
        if (path === vaultCollection && req.method === "POST") {
          if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
            throw new ApiError(429, "UPLOAD_BUSY", "Too many uploads in progress. Try again shortly.");
          }
          activeUploads++;
          try {
            const upload = await readVaultUpload(req);
            const document = await useVault(() => vault.insert(upload, email));
            return sendJson(res, 201, { document });
          } finally {
            activeUploads--;
          }
        }
        if (vaultMatch && !vaultMatch[2] && req.method === "PATCH") {
          const { title, accessLevel } = await readJson(req, "title", "accessLevel");
          const metadata = validateDocumentMetadata(title, accessLevel);
          const document = await useVault(() => vault.update(vaultMatch[1], metadata));
          if (!document) throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
          return sendJson(res, 200, { document });
        }
        if (vaultMatch && !vaultMatch[2] && req.method === "DELETE" && accessAdmin) {
          await accessAdmin.deleteArchivedDocument(session, vaultMatch[1]);
          res.writeHead(204);
          return res.end();
        }
        if (vaultMatch?.[2] === "/scopes" && req.method === "POST") {
          const input = await readJson(req, "scopes", "version?");
          const scopes = normalizedScopes(input.scopes);
          if (!scopes) throw new ApiError(400, "INVALID_SCOPES", "Use valid department and project codes.");
          if (accessAdmin) {
            if (hardenedScopes && input.version === undefined) throw new ApiError(428, "VERSION_REQUIRED", "Provide the current scope version.");
            if (input.version !== undefined && !validVersion(input.version)) throw new ApiError(400, "INVALID_VERSION", "Provide a valid scope version.");
            const version = input.version ?? await accessAdmin.getDocumentScopeVersion(vaultMatch[1]);
            if (version === undefined) throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
            const scopeVersion = await accessAdmin.updateDocumentScopes(session, vaultMatch[1], scopes, version);
            return sendJson(res, 200, { scopes, scopeVersion });
          }
          const updated = await useVault(() => vault.setDocumentScopes(vaultMatch[1], scopes));
          if (!updated) throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
          return sendJson(res, 200, { scopes: updated });
        }
        if (path === "/api/admin/account-scopes" && req.method === "GET") {
          const emails = new URLSearchParams(req.url.slice(path.length)).getAll("email");
          const account = normalizeEmail(emails[0]);
          if (emails.length !== 1 || !validCredentials(account, "x")) {
            throw new ApiError(400, "INVALID_EMAIL", "Use one valid account email.");
          }
          const scopes = await useVault(() => vault.getAccountScopes(account, Boolean(accessAdmin)));
          if (scopes === null) throw new ApiError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
          return sendJson(res, 200, accessAdmin ? { email: account, ...scopes } : { email: account, scopes });
        }
        if (path === "/api/admin/account-scopes" && req.method === "POST") {
          const input = await readJson(req, "email", "scopes", "version?");
          const account = normalizeEmail(input.email);
          const scopes = normalizedScopes(input.scopes);
          if (!scopes || !validCredentials(account, "x")) throw new ApiError(400, "INVALID_SCOPES", "Use an account email and valid department and project codes.");
          if (accessAdmin) {
            if (hardenedScopes && input.version === undefined) throw new ApiError(428, "VERSION_REQUIRED", "Provide the current account version.");
            if (input.version !== undefined && !validVersion(input.version)) throw new ApiError(400, "INVALID_VERSION", "Provide a valid account version.");
            const version = input.version ?? await accessAdmin.getUserVersion(account);
            if (version === undefined) throw new ApiError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
            await accessAdmin.updateUser(session, account, { version, scopes }, "ACCOUNT_SCOPES_UPDATED");
            return sendJson(res, 200, { scopes });
          }
          const updated = await useVault(() => vault.setAccountScopes(account, scopes));
          if (!updated) throw new ApiError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
          return sendJson(res, 200, { scopes: updated });
        }
        if (vaultMatch?.[2] === "/archive" && req.method === "POST") {
          const document = await useVault(() => vault.archive(vaultMatch[1]));
          if (!document) throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
          return sendJson(res, 200, { document });
        }
        throw new ApiError(404, "NOT_FOUND", "API endpoint not found.");
      }

      if (req.method === "GET" && path === "/api/audit") {
        requirePermission(await requireSession(req), "audit.read");
        return sendJson(res, 200, { events: await useAudit(() => audit.list()) });
      }

      if (!loginMode && req.method === "POST" && path === "/api/demo/session") {
        const role = await readJson(req, "role");
        if (!isDemoRole(role)) {
          throw new ApiError(400, "INVALID_ROLE", "Use intern, employee, or admin.");
        }
        const token = await issueSession(role);
        return sendJson(res, 201, { token, role, expiresInSeconds: SESSION_TTL_MS / 1000 });
      }

      if (req.method === "POST" && path === "/api/security/scan") {
        const session = await requireSession(req);
        requirePermission(session, "scanner.use");
        const prompt = await readJson(req, "prompt");
        if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 1000) {
          throw new ApiError(400, "INVALID_PROMPT", "Enter a prompt of 1–1,000 characters.");
        }
        let result;
        try {
          result = await scanPrompt(prompt);
        } catch {
          throw new ApiError(503, "SCANNER_UNAVAILABLE", "The Python scanner is unavailable. Check the backend setup.");
        }
        if (orchestrator && !shouldBlockChatScan(result)) {
          const trail = [];
          const masked_prompt = await inspectModels("input", { text: result.masked_prompt }, trail, session);
          return sendJson(res, 200, { ...result, masked_prompt, security: summarizeInspection(trail) });
        }
        return sendJson(res, 200, result);
      }

      if (req.method === "POST" && chatResetPath) {
        const session = await requireSession(req);
        requirePermission(session, "chat.enterprise");
        if (sessionStore) {
          if (!await useSessions(() => sessionStore.reset(session.token))) {
            throw new ApiError(401, "SESSION_REQUIRED", "Sign in to start a session.");
          }
        } else {
          session.chatRevision++;
          delete session.lastQuestion;
        }
        res.writeHead(204);
        return res.end();
      }

      if (req.method === "POST" && path === "/api/chat") {
        const session = await requireSession(req);
        if (activeChats >= 8) throw new ApiError(429, "CHAT_BUSY", "Too many concurrent chats. Try again shortly.");
        activeChats++;
        processingChat = true;
        const { role, chatRevision, lastQuestion } = session;
        const { message: value, mode: chatMode = "enterprise" } = await readJson(req, "message", "mode?");
        if (!["general", "enterprise"].includes(chatMode)) {
          throw new ApiError(400, "INVALID_CHAT_MODE", "Use general or enterprise.");
        }
        if (typeof value !== "string" || value.trim().length === 0 || value.length > 500) {
          throw new ApiError(400, "INVALID_MESSAGE", "Enter a message of 1–500 characters.");
        }

        const question = value.trim();
        requirePermission(session, `chat.${chatMode}`);
        if (chatMode === "general") {
          if (!hasKnowledge) throw new ApiError(503, "GENERAL_CHAT_UNAVAILABLE", "General chat requires integrated login mode.");
          return await generalChat(res, session, question);
        }
        const matches = includeCatalog ? findRequestedRecords(question) : [];
        if (matches.some(({ access }) => !canRead(role, access, session.permissions))) {
          await useAudit(() => audit.record({ role, decision: "denied", reasonCode: "ACCESS_DENIED" }));
          throw new ApiError(403, "ACCESS_DENIED", "Your demo role cannot access the requested information.");
        }
        if (hasKnowledge) {
          return await integratedChat(res, session, question, matches, chatRevision, lastQuestion);
        }
        if (orchestrator) throw new ApiError(503, "MODEL_MODE_REQUIRED", "Combined inspection requires integrated chat.");
        if (matches.length !== 1) {
          throw new ApiError(422, "TOPIC_REQUIRED", "Ask about one supported company topic at a time.");
        }

        // The access decision must be recorded before an approved record reaches the provider.
        await useAudit(() => audit.record({ role, decision: "allowed", reasonCode: "ACCESS_ALLOWED" }));
        const { id, title, content } = matches[0];
        let answer;
        try {
          answer = await generateAnswer({ question, record: { id, title, content } });
          if (typeof answer !== "string" || !answer.trim()) throw new Error("No answer");
        } catch {
          throw new ApiError(502, "ANSWER_UNAVAILABLE", "The answer service is unavailable.");
        }
        if (sessionStore) await revalidateSession(session);
        return sendJson(res, 200, { answer, source: { id, title } });
      }

      throw new ApiError(404, "NOT_FOUND", "API endpoint not found.");
    } catch (error) {
      req.resume();
      if (error instanceof ApiError || error instanceof VaultInputError || error instanceof AccessAdminError) {
        const session = activitySessions.get(req);
        if (session && (error.status === 403 || error.code === "MODEL_REVIEW_REQUIRED")) {
          await recordActivity(session.email, "denied_requests_5m");
        }
        return sendJson(res, error.status, { code: error.code, message: error.message,
          ...(error.security ? { security: error.security } : {}) });
      }
      return sendJson(res, 500, { code: "INTERNAL_ERROR", message: "Something went wrong." });
    } finally {
      if (processingChat) activeChats--;
    }
  });
}
