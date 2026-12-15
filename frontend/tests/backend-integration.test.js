import test from "node:test";
import assert from "node:assert/strict";
import { createServer as httpServer } from "node:http";
import { randomUUID } from "node:crypto";
import { createServer } from "../../TrustGate-backend/src/server.js";
import { AccessAdminError } from "../../TrustGate-backend/src/postgres-access-admin.js";
import { organizationRequestHandler } from "../../TrustGate-backend/src/organization-backend.js";
import { listenForFetch } from "../../TrustGate-backend/test-support/http-server.js";
import {
  client,
  login,
  getCurrentUser,
  logout,
  getMfaStatus,
  startMfaEnrollment,
  confirmMfaEnrollment,
  regenerateMfaRecoveryCodes,
  disableMfa,
  getWorkspaces,
  updateWorkspace,
  getWorkspaceMembers,
  createWorkspaceMember,
  updateWorkspaceMember,
  resetWorkspaceMemberPassword,
  switchOrganization,
  getAdminUsers,
  getAdminRoles,
  createAdminRole,
  updateAdminRole,
  getAccountScopeRecord,
  updateAccountScopes,
  sendChat,
  getChatHistoryPage,
  deleteChatHistory,
  resetChatContext,
  getReadableDocuments,
  getVaultDocuments,
  uploadVaultDocument,
  updateVaultDocument,
  archiveVaultDocument,
  updateVaultScopes,
  deleteVaultDocument,
  getSecurityModels,
  getSecurityModelsHealth,
  scanPrompt,
  getIncidents,
  updateIncident,
  getAuditEvents,
} from "../src/services/api.js";
import { getFiveModelStatuses } from "../src/services/modelApi.js";
import { classifyChatFailure } from "../src/features/chat/services/chatErrors.js";
import { combinedRiskDisplayDecision } from "../src/utils/combinedRisk.js";

function createInMemoryTenant(slug, initialName) {
  let workspace = { slug, name: initialName, version: 1 };
  let mfaEnabled = true;
  let mfaPending = false;
  let recoveryRemaining = 10;
  let chatModeBehavior = "normal";
  const sessions = new Map();
  const auditEvents = [
    { id: "aud-1", timestamp: "2026-12-14T01:00:00.000Z", role: "admin", decision: "allowed", reasonCode: "ACCESS_ALLOWED" },
  ];
  const users = new Map([
    ["admin@example.invalid", { email: "admin@example.invalid", role: "admin", active: true, version: 1, scopes: [{ kind: "department", value: "sec" }], scopeVersion: 1 }],
    ["employee@example.invalid", { email: "employee@example.invalid", role: "employee", active: true, version: 0, scopes: [{ kind: "department", value: "eng" }], scopeVersion: 0 }],
    ["suspended@example.invalid", { email: "suspended@example.invalid", role: "intern", active: false, version: 0, scopes: [], scopeVersion: 0 }],
  ]);
  const roles = new Map([
    ["intern", { name: "intern", permissions: ["chat.general"], version: 0 }],
    ["employee", { name: "employee", permissions: ["chat.general", "chat.enterprise", "vault.read", "history.read", "history.delete", "scanner.use"], version: 0 }],
    ["admin", { name: "admin", permissions: ["chat.general", "chat.enterprise", "vault.read", "history.read", "history.delete", "scanner.use", "incidents.read", "incidents.update", "audit.read"], version: 0 }],
  ]);
  const historyRows = [
    { id: "11111111-1111-4111-8111-111111111111", mode: "enterprise", question: "Q3?", answer: "A3", sourceIds: ["doc-1"], createdAt: "2026-12-14T00:03:00.000Z" },
    { id: "22222222-2222-4222-8222-222222222222", mode: "enterprise", question: "Q2?", answer: "A2", sourceIds: ["doc-1"], createdAt: "2026-12-14T00:02:00.000Z" },
    { id: "33333333-3333-4333-8333-333333333333", mode: "enterprise", question: "Q1?", answer: "A1", sourceIds: ["doc-1"], createdAt: "2026-12-14T00:01:00.000Z" },
  ];
  const docId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const docs = new Map([
    [docId, { id: docId, title: `${slug} Handbook`, filename: "handbook.pdf", mimeType: "application/pdf", sizeBytes: 128, accessLevel: "employee", scanStatus: "clean", createdAt: "2026-12-14T00:00:00.000Z", updatedAt: "2026-12-14T00:00:00.000Z", archivedAt: null, scopes: [{ kind: "department", value: "sec" }], scopeVersion: 1 }],
  ]);
  const incidents = [
    { id: "1", timestamp: "2026-12-14T00:10:00.000Z", type: "PROMPT_BLOCKED", severity: "high", role: "employee", status: "open", documentId: null },
  ];

  const authenticate = async (email, password) => {
    if (password !== "correct-horse-battery-staple") return null;
    const u = users.get(email);
    if (!u || !u.active) return null;
    const permList = roles.get(u.role)?.permissions || [];
    return { email: u.email, role: u.role, version: u.version, permissions: permList };
  };
  const sessionStore = {
    async create(token, session) { sessions.set(token, { ...session, token }); },
    async get(token) { return token ? sessions.get(token) || null : null; },
    async delete(token) { sessions.delete(token); },
    async reset(token) {
      const s = sessions.get(token);
      if (!s) return false;
      s.chatRevision = (s.chatRevision || 0) + 1;
      delete s.lastQuestion;
      return true;
    },
    async update() {},
  };
  const mfa = {
    async status() { return { enabled: mfaEnabled, enrollmentPending: mfaPending, recoveryCodesRemaining: recoveryRemaining }; },
    async start() { mfaPending = true; return { status: "ok", secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/TrustGate:admin@example.invalid?secret=JBSWY3DPEHPK3PXP" }; },
    async verify(_acc, input, action) {
      if (action === "login") {
        if (!mfaEnabled) return { status: "ok" };
        if (!input.otp && !input.recoveryCode) return { status: "required" };
        if (input.otp === "012345" || input.recoveryCode === "a".repeat(32)) return { status: "ok" };
        return { status: "invalid" };
      }
      if (action === "confirm") {
        if (input.otp !== "012345") return { status: "invalid" };
        mfaEnabled = true; mfaPending = false;
        return { status: "ok", recoveryCodes: Array.from({ length: 10 }, (_, i) => String(i).repeat(32)) };
      }
      if (action === "regenerate") {
        if (input.otp !== "012345") return { status: "invalid" };
        recoveryRemaining = 10;
        return { status: "ok", recoveryCodes: Array.from({ length: 10 }, (_, i) => String((i + 1) % 10).repeat(32)) };
      }
      if (action === "disable") {
        if (input.otp !== "012345" && input.recoveryCode !== "a".repeat(32)) return { status: "invalid" };
        mfaEnabled = false;
        return { status: "ok" };
      }
      return { status: "invalid" };
    },
  };
  const accessAdmin = {
    async workspace() { return { ...workspace }; },
    async updateWorkspace(_actor, _slug, { name, version }) {
      if (version !== workspace.version) throw new AccessAdminError(409, "STALE_VERSION", "Stale workspace version");
      workspace = { ...workspace, name, version: workspace.version + 1 };
      return { ...workspace };
    },
    async listUsers(after = "", { search = "", role = null, active = null, limit = 100 } = {}) {
      let list = [...users.values()].sort((a, b) => a.email.localeCompare(b.email));
      if (after) list = list.filter(u => u.email > after);
      if (search) list = list.filter(u => u.email.includes(search));
      if (role) list = list.filter(u => u.role === role);
      if (active !== null) list = list.filter(u => u.active === active);
      return list.slice(0, limit);
    },
    async createUser(_actor, email, role, _password) {
      const rec = { email, role, active: true, version: 0, scopes: [], scopeVersion: 0 };
      users.set(email, rec);
      return rec;
    },
    async updateUser(_actor, email, patch) {
      const u = users.get(email);
      if (!u) throw new AccessAdminError(404, "ACCOUNT_NOT_FOUND", "Not found");
      if (patch.version !== u.version) throw new AccessAdminError(409, "STALE_VERSION", "Stale version");
      const updated = { ...u, ...(patch.role !== undefined ? { role: patch.role } : {}), ...(patch.active !== undefined ? { active: patch.active } : {}), ...(patch.scopes !== undefined ? { scopes: patch.scopes } : {}), version: u.version + 1 };
      users.set(email, updated);
      return updated;
    },
    async getUserVersion(email) { return users.get(email)?.version; },
    async listRoles() { return [...roles.values()]; },
    async saveRole(_actor, name, permissions, version) {
      const existing = roles.get(name);
      if (existing && version !== existing.version) throw new AccessAdminError(409, "STALE_VERSION", "Stale role version");
      const saved = { name, permissions, version: existing ? existing.version + 1 : 0 };
      roles.set(name, saved);
      return saved;
    },
    async getDocumentScopeVersion(id) { return docs.get(id)?.scopeVersion; },
    async updateDocumentScopes(_actor, id, scopes, version) {
      const d = docs.get(id);
      if (!d) throw new AccessAdminError(404, "DOCUMENT_NOT_FOUND", "Doc not found");
      if (version !== d.scopeVersion) throw new AccessAdminError(409, "STALE_VERSION", "Stale scope version");
      d.scopes = scopes; d.scopeVersion += 1;
      return d.scopeVersion;
    },
    async deleteArchivedDocument(_actor, id) {
      const d = docs.get(id);
      if (!d) throw new AccessAdminError(404, "DOCUMENT_NOT_FOUND", "Doc not found");
      if (!d.archivedAt) throw new AccessAdminError(409, "DOCUMENT_ACTIVE", "Document is active");
      docs.delete(id);
    },
  };
  const vault = {
    async listReadable() { return [...docs.values()].filter(d => !d.archivedAt && d.scanStatus === "clean"); },
    async listAdmin() { return [...docs.values()]; },
    async insert(upload, _email) {
      const id = randomUUID();
      const doc = { id, title: upload.title, filename: upload.filename || "upload.pdf", mimeType: upload.mimeType, sizeBytes: upload.sizeBytes, accessLevel: upload.accessLevel, scanStatus: "pending_scan", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), archivedAt: null, scopes: [], scopeVersion: 0 };
      docs.set(id, doc);
      return doc;
    },
    async update(id, metadata) {
      const d = docs.get(id); if (!d) return null;
      Object.assign(d, metadata, { updatedAt: new Date().toISOString() });
      return d;
    },
    async archive(id) {
      const d = docs.get(id); if (!d) return null;
      d.archivedAt = new Date().toISOString();
      return d;
    },
    async getAccountScopes(email) {
      const u = users.get(email);
      return u ? { scopes: u.scopes, version: u.version } : null;
    },
    async setAccountScopes(email, scopes, expectedVersion) {
      const u = users.get(email);
      if (!u) return { status: "missing" };
      if (expectedVersion !== u.scopeVersion) return { status: "conflict" };
      u.scopes = scopes; u.scopeVersion += 1;
      return { status: "ok", scopes };
    },
  };
  const knowledge = {
    async isChatPaused() { return false; },
    async search() {
      return [...docs.values()].filter(d => !d.archivedAt && d.scanStatus === "clean").map(d => ({
        id: d.id, title: d.title, body: `Approved ${slug} handbook content.`, accessLevel: d.accessLevel,
      }));
    },
    async sourcesReadable() { return true; },
    async listIncidents() { return [...incidents]; },
    async updateIncident(id, status) {
      const inc = incidents.find(i => i.id === id);
      if (!inc) return null;
      inc.status = status;
      return { ...inc };
    },
    async recordIncident() {},
    async recordPromptBlock() {},
  };
  const history = {
    async list({ mode, page }) {
      const filtered = historyRows.filter(r => r.mode === mode);
      if (!page) return filtered;
      let start = 0;
      if (page.cursor) {
        const [, cursorId] = page.cursor;
        const idx = filtered.findIndex(r => r.id === cursorId);
        start = idx >= 0 ? idx + 1 : filtered.length;
      }
      const slice = filtered.slice(start, start + page.limit);
      const next = start + page.limit < filtered.length
        ? Buffer.from(JSON.stringify([slice.at(-1).createdAt.replace(/\.(\d{3})Z$/, ".$1000Z"), slice.at(-1).id])).toString("base64url")
        : null;
      return { history: slice, nextCursor: next };
    },
    async save({ mode, question, answer, vaultIds }) {
      if (chatModeBehavior === "unpersisted") return null;
      const id = randomUUID();
      historyRows.unshift({ id, mode, question, answer, sourceIds: vaultIds, createdAt: new Date().toISOString() });
      return id;
    },
    async remove(_email, id) {
      const idx = historyRows.findIndex(r => r.id === id);
      if (idx === -1) return false;
      historyRows.splice(idx, 1);
      return true;
    },
  };
  const orchestrator = {
    configuration: () => [
      { modelId: "injection_jailbreak", mandatory: false, configured: true },
      { modelId: "phishing", mandatory: false, configured: false },
      { modelId: "behavioral", mandatory: false, configured: false },
      { modelId: "dlp", mandatory: true, configured: true },
      { modelId: "document_rag", mandatory: true, configured: true },
    ],
    health: async () => [
      { modelId: "injection_jailbreak", mandatory: false, status: "ready", modelVersion: "member01-tfidf-v4", latencyMs: 4.2 },
      { modelId: "phishing", mandatory: false, status: "unconfigured" },
      { modelId: "behavioral", mandatory: false, status: "unconfigured" },
      { modelId: "dlp", mandatory: true, status: "ready", modelVersion: "dlp-v1", latencyMs: 6.1 },
      { modelId: "document_rag", mandatory: true, status: chatModeBehavior === "unavailable" ? "unavailable" : "ready", modelVersion: "doc-v1", latencyMs: 7.4 },
    ],
    inspect: async (stage, input) => {
      if (chatModeBehavior === "unavailable") {
        return {
          stage, decision: "REVIEW", reason: "MANDATORY_UNAVAILABLE", text: input.text,
          models: [{ modelId: "dlp", mandatory: true, status: "unavailable" }],
        };
      }
      if (chatModeBehavior === "review") {
        return {
          stage, decision: "REVIEW", reason: "MANDATORY_REVIEW", text: input.text,
          models: [{ modelId: "dlp", mandatory: true, status: "ok", modelVersion: "dlp-v1", riskScore: 65, latencyMs: 5, disposition: "review", findings: [{ type: "SENSITIVE_DATA", confidence: 0.91 }] }],
        };
      }
      if (chatModeBehavior === "block") {
        return {
          stage, decision: "BLOCK", reason: "DOCUMENT_THREAT", text: input.text,
          models: [{ modelId: "document_rag", mandatory: true, status: "ok", modelVersion: "doc-v1", riskScore: 95, latencyMs: 8, disposition: "block", findings: [{ type: "DOCUMENT_INJECTION", confidence: 0.96 }] }],
        };
      }
      const models = [
        { modelId: "injection_jailbreak", mandatory: false, status: "ok", modelVersion: "member01-tfidf-v4", riskScore: 2, latencyMs: 3, disposition: "allow", findings: [] },
        { modelId: "dlp", mandatory: true, status: "ok", modelVersion: "dlp-v1", riskScore: 0, latencyMs: 4, disposition: "allow", findings: [] },
        { modelId: "phishing", mandatory: false, status: "unavailable" },
      ];
      if (["retrieval", "document"].includes(stage)) {
        models.push({ modelId: "document_rag", mandatory: true, status: "ok", modelVersion: "doc-v1", riskScore: 0, latencyMs: 4, disposition: "allow", findings: [] });
      }
      return { stage, decision: "ALLOW", reason: "NO_SIGNAL", text: input.text, models };
    },
  };
  const audit = {
    async record(entry) { auditEvents.unshift({ ...entry, timestamp: new Date().toISOString() }); },
    async list() { return [...auditEvents]; },
  };

  return {
    slug,
    sessions,
    setBehavior: (b) => { chatModeBehavior = b; },
    serverOptions: (organizationService) => ({
      organization: slug,
      accountSource: "postgres",
      hardenedScopes: true,
      allowedOrigins: ["http://127.0.0.1:5173"],
      authenticate,
      sessionStore,
      mfa,
      accessAdmin,
      vault,
      knowledge,
      history,
      orchestrator,
      audit,
      organizationService,
      scanPrompt: async text => ({ decision: "ALLOW", risk_level: "LOW", risk_score: 0, masked_prompt: text, threats: [] }),
      generateGeneral: async (q) => `General answer to: ${q}`,
      generateGrounded: async ({ sources }) => `Enterprise answer grounded in ${sources[0]?.title || "doc"}.`,
    }),
  };
}

test("frontend API integrates with the approved backend HTTP handlers and controlled services", async (t) => {
  const defaultTenant = createInMemoryTenant("default", "Default Workspace");
  const northTenant = createInMemoryTenant("north", "North Workspace");

  let serverOptionsBySlug;
  const orgService = (slug) => {
    if (slug === "default") return serverOptionsBySlug.get("default");
    if (slug === "north") return serverOptionsBySlug.get("north");
    return undefined;
  };
  serverOptionsBySlug = new Map([
    ["default", defaultTenant.serverOptions(orgService)],
    ["north", northTenant.serverOptions(orgService)],
  ]);

  const handlers = new Map([
    ["default", createServer(serverOptionsBySlug.get("default")).listeners("request")[0]],
    ["north", createServer(serverOptionsBySlug.get("north")).listeners("request")[0]],
  ]);

  const directory = {
    async resolve(token) {
      if (northTenant.sessions.has(token)) return "north";
      return "default";
    },
  };

  const base = await listenForFetch(t, httpServer(organizationRequestHandler(directory, handlers)));
  const prevBaseUrl = client.defaults.baseURL;
  let cookieHeader = "";

  const reqInterceptor = client.interceptors.request.use((config) => {
    config.headers = config.headers || {};
    config.headers.Origin = "http://127.0.0.1:5173";
    if (cookieHeader) config.headers.Cookie = cookieHeader;
    return config;
  });
  const resInterceptor = client.interceptors.response.use((response) => {
    const setCookies = response.headers["set-cookie"];
    if (Array.isArray(setCookies)) {
      for (const raw of setCookies) {
        const [pair] = raw.split(";");
        if (raw.includes("Max-Age=0")) cookieHeader = "";
        else cookieHeader = pair;
      }
    }
    return response;
  });

  client.defaults.baseURL = base;
  t.after(() => {
    client.defaults.baseURL = prevBaseUrl;
    client.interceptors.request.eject(reqInterceptor);
    client.interceptors.response.eject(resInterceptor);
  });

  // 1. Login MFA challenge -> leading zero OTP -> session restore
  await assert.rejects(
    () => login("admin@example.invalid", "correct-horse-battery-staple"),
    (err) => err.status === 401 && err.code === "MFA_REQUIRED",
  );
  await assert.rejects(
    () => login("admin@example.invalid", "correct-horse-battery-staple", { otp: "999999" }),
    (err) => err.status === 401 && err.code === "INVALID_MFA",
  );
  const loggedIn = await login("admin@example.invalid", "correct-horse-battery-staple", { otp: "012345" });
  assert.equal(loggedIn.user.email, "admin@example.invalid");
  assert.equal(loggedIn.organization, "default");
  const me = await getCurrentUser();
  assert.equal(me.user.role, "admin");

  // 2. MFA status, recovery regeneration (clears session cookie), re-login
  const mfaStatus = await getMfaStatus();
  assert.equal(mfaStatus.enabled, true);
  assert.equal(mfaStatus.recoveryCodesRemaining, 10);
  const regen = await regenerateMfaRecoveryCodes("correct-horse-battery-staple", "012345");
  assert.equal(regen.recoveryCodes.length, 10);
  assert.equal(cookieHeader, ""); // session revoked by server
  await assert.rejects(() => getCurrentUser(), (err) => err.status === 401);

  // Re-login with recovery code
  await login("admin@example.invalid", "correct-horse-battery-staple", { recoveryCode: "a".repeat(32) });

  // 3. Workspaces & versioned rename + 409 conflict
  const workspaces = await getWorkspaces();
  assert.equal(workspaces.length, 1);
  assert.equal(workspaces[0].slug, "default");
  const renamed = await updateWorkspace("default", "Default Renamed", workspaces[0].version);
  assert.equal(renamed.workspace.name, "Default Renamed");
  await assert.rejects(
    () => updateWorkspace("default", "Stale", workspaces[0].version),
    (err) => err.status === 409 && err.code === "STALE_VERSION",
  );

  // 4. Admin users search/filter/pagination, roles, account scopes (428 & 409)
  const page1 = await getWorkspaceMembers("default", "", undefined, { limit: 2 });
  assert.equal(page1.users.length, 2);
  assert.ok(page1.nextAfter);
  const page2 = await getWorkspaceMembers("default", page1.nextAfter, undefined, { limit: 2 });
  assert.equal(page2.users.length, 1);
  assert.equal(page2.nextAfter, null);
  const suspendedOnly = await getAdminUsers("", undefined, { status: "suspended" });
  assert.equal(suspendedOnly.users.length, 1);
  assert.equal(suspendedOnly.users[0].email, "suspended@example.invalid");

  await createWorkspaceMember("default", { email: "newuser@example.invalid", role: "employee", password: "very-long-valid-password-16" });
  const createdUser = (await getAdminUsers("", undefined, { search: "newuser" })).users[0];
  assert.equal(createdUser.role, "employee");
  const updatedUser = await updateWorkspaceMember("default", "newuser@example.invalid", { version: createdUser.version, active: false });
  assert.equal(updatedUser.user.active, false);
  await resetWorkspaceMemberPassword("default", "newuser@example.invalid", updatedUser.user.version, "another-long-valid-password");

  const rolesData = await getAdminRoles();
  assert.ok(rolesData.permissions.includes("incidents.read"));
  const customRole = await createAdminRole("analyst", ["incidents.read", "audit.read"]);
  assert.equal(customRole.role.name, "analyst");
  const patchedRole = await updateAdminRole("analyst", customRole.role.version, ["incidents.read"]);
  assert.deepEqual(patchedRole.role.permissions, ["incidents.read"]);

  const scopeRec = await getAccountScopeRecord("employee@example.invalid");
  await assert.rejects(
    () => updateAccountScopes("employee@example.invalid", scopeRec.version + 99, [{ kind: "department", value: "sec" }]),
    (err) => err.status === 409 && err.code === "STALE_VERSION",
  );
  const savedScopes = await updateAccountScopes("employee@example.invalid", scopeRec.version, [{ kind: "department", value: "sec" }]);
  assert.equal(savedScopes.scopes[0].value, "sec");

  // 5. Chat (General & Enterprise), history cursor paging, delete, reset, fail-closed 409/503/403
  const genRes = await sendChat("What is MFA?", "general");
  assert.match(genRes.answer, /General answer/);
  const entRes = await sendChat("What is in the handbook?", "enterprise");
  assert.match(entRes.answer, /Approved default handbook content/);
  assert.ok(entRes.sources?.length >= 1);
  assert.equal(entRes.security.schemaVersion, "1.0");
  assert.equal(combinedRiskDisplayDecision(entRes.security), "ALLOW");
  assert.match(JSON.stringify(entRes.security), /"modelId":"phishing","mandatory":false,"status":"unavailable"/);

  const histPage1 = await getChatHistoryPage("enterprise", { limit: 2 });
  assert.equal(histPage1.history.length, 2);
  assert.ok(histPage1.nextCursor);
  const histPage2 = await getChatHistoryPage("enterprise", { limit: 2, cursor: histPage1.nextCursor });
  assert.equal(histPage2.history.length, 2);
  assert.equal(histPage2.nextCursor, null);
  await deleteChatHistory(histPage1.history[0].id);
  await resetChatContext();

  defaultTenant.setBehavior("review");
  await assert.rejects(
    () => sendChat("Review test", "enterprise"),
    (err) => err.status === 409 && err.code === "MODEL_REVIEW_REQUIRED" && classifyChatFailure(err).kind === "inspection-review",
  );
  defaultTenant.setBehavior("unavailable");
  await assert.rejects(
    () => sendChat("Outage test", "enterprise"),
    (err) => err.status === 503 && err.code === "MODEL_INSPECTION_UNAVAILABLE" && classifyChatFailure(err).kind === "inspection-unavailable",
  );
  defaultTenant.setBehavior("block");
  await assert.rejects(
    () => sendChat("Block test", "enterprise"),
    (err) => err.status === 403 && err.code === "MODEL_BLOCKED" && classifyChatFailure(err).kind === "blocked",
  );
  defaultTenant.setBehavior("normal");

  // 6. Vault upload -> edit -> scopes (409 + versioned) -> archive -> delete (active fails, archived 204)
  const readable = await getReadableDocuments();
  assert.equal(readable.length, 1);
  const form = new FormData();
  form.append("title", "Quarterly Policy");
  form.append("accessLevel", "employee");
  form.append("file", new Blob(["%PDF-1.4\nSynthetic content"], { type: "application/pdf" }), "policy.pdf");
  const uploaded = await uploadVaultDocument(form);
  assert.equal(uploaded.document.scanStatus, "pending_scan");
  const vaultList = await getVaultDocuments();
  assert.equal(vaultList.length, 2);
  await updateVaultDocument(uploaded.document.id, { title: "Quarterly Policy v2", accessLevel: "confidential" });
  const scopeUpdated = await updateVaultScopes(uploaded.document.id, [{ kind: "department", value: "sec" }], uploaded.document.scopeVersion);
  assert.equal(scopeUpdated.scopeVersion, 1);
  await assert.rejects(
    () => deleteVaultDocument(uploaded.document.id),
    (err) => err.status === 409 && err.code === "DOCUMENT_ACTIVE",
  );
  await archiveVaultDocument(uploaded.document.id);
  await deleteVaultDocument(uploaded.document.id);

  // 7. Five-model config/health, scan, incidents, audit
  const modelsCfg = await getSecurityModels();
  assert.equal(modelsCfg.length, 5);
  const modelsHealth = await getSecurityModelsHealth();
  assert.equal(modelsHealth.enabled, true);
  const fiveStatuses = await getFiveModelStatuses();
  assert.equal(fiveStatuses.find(m => m.model_id === "dlp").status, "ready");
  assert.equal(fiveStatuses.find(m => m.model_id === "phishing").status, "unconfigured");

  defaultTenant.setBehavior("unavailable");
  const degradedHealth = await getSecurityModelsHealth();
  assert.equal(degradedHealth.models.find(m => m.modelId === "document_rag").status, "unavailable");
  defaultTenant.setBehavior("normal");

  const scanRes = await scanPrompt("Safe meeting agenda");
  assert.equal(scanRes.decision, "ALLOW");
  assert.equal(scanRes.security.schemaVersion, "1.0");

  const incList = await getIncidents();
  assert.equal(incList[0].status, "open");
  const acked = await updateIncident("1", "acknowledged");
  assert.equal(acked.incident.status, "acknowledged");
  const auditList = await getAuditEvents();
  assert.ok(auditList.length >= 1);

  // 7b. Credentialed SSE /api/security/alerts check
  const sseAbort = new AbortController();
  const sseRes = await fetch(base + "/api/security/alerts", {
    headers: { Cookie: cookieHeader, Origin: "http://127.0.0.1:5173" },
    signal: sseAbort.signal,
  });
  assert.equal(sseRes.status, 200);
  assert.match(sseRes.headers.get("content-type") || "", /text\/event-stream/);
  sseAbort.abort();

  // 8. Tenant switch with MFA & verify isolation
  await assert.rejects(
    () => switchOrganization("north", "correct-horse-battery-staple"),
    (err) => err.status === 401 && err.code === "MFA_REQUIRED",
  );
  const switched = await switchOrganization("north", "correct-horse-battery-staple", { otp: "012345" });
  assert.equal(switched.organization, "north");
  const northWorkspaces = await getWorkspaces();
  assert.equal(northWorkspaces[0].slug, "north");
  const northDocs = await getReadableDocuments();
  assert.match(northDocs[0].title, /north Handbook/);

  // 9. MFA start/disable & logout
  const mfaStarted = await startMfaEnrollment("correct-horse-battery-staple");
  assert.ok(mfaStarted.secret);
  await disableMfa("correct-horse-battery-staple", { otp: "012345" });
  assert.equal(cookieHeader, "");
  await login("admin@example.invalid", "correct-horse-battery-staple", { otp: "012345" });
  await logout();
  assert.equal(cookieHeader, "");
});
