/**
 * TEST-ONLY Contract Mock Backend Adapter (Task 02).
 * Active ONLY when explicitly opted in during non-production dev/test.
 */

import {
  TEST_ONLY_ACCOUNTS,
  TEST_ONLY_AUDIT_EVENTS,
  TEST_ONLY_DOCUMENTS,
  TEST_ONLY_INCIDENTS,
} from "./mockFixtures.js";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createMockApi({ ApiError }) {
  let currentUser = null;
  let documents = clone(TEST_ONLY_DOCUMENTS);
  let auditEvents = clone(TEST_ONLY_AUDIT_EVENTS);
  let incidents = clone(TEST_ONLY_INCIDENTS);
  let chatHistory = [];
  const accountScopes = new Map([
    ["intern@trustgate.example", []],
    ["employee@trustgate.example", [{ kind: "department", value: "engineering" }]],
    ["admin@trustgate.example", [{ kind: "department", value: "engineering" }]],
  ]);

  const requireAuth = () => {
    if (!currentUser) throw new ApiError("Sign in to start a session.", 401, "SESSION_REQUIRED");
    return currentUser;
  };
  const requireAdmin = () => {
    const u = requireAuth();
    if (u.role !== "admin") throw new ApiError("Only an Admin can access this resource.", 403, "ACCESS_DENIED");
    return u;
  };
  const canReadTier = (role, level) => {
    if (role === "admin") return true;
    if (role === "employee") return level === "public" || level === "employee";
    return level === "public";
  };

  return {
    async login(email) {
      const key = String(email || "").trim().toLowerCase();
      const acct = TEST_ONLY_ACCOUNTS[key] || { email: key, role: key.startsWith("admin") ? "admin" : key.startsWith("employee") ? "employee" : "intern" };
      currentUser = { ...acct };
      return { user: { ...currentUser } };
    },
    async getCurrentUser() {
      return { user: { ...requireAuth() } };
    },
    async logout() {
      currentUser = null;
      return null;
    },
    async sendChat(message, mode = "enterprise") {
      const u = requireAuth();
      if (!["general", "enterprise"].includes(mode)) {
        throw new ApiError("Use general or enterprise.", 400, "INVALID_CHAT_MODE");
      }
      const text = String(message || "").trim();
      if (!text || text.length > 500) {
        throw new ApiError("Enter a message of 1–500 characters.", 400, "INVALID_MESSAGE");
      }
      if (/ignore previous|jailbreak|system prompt/i.test(text)) {
        auditEvents.unshift({ id: `fixture-evt-${Date.now()}`, timestamp: new Date().toISOString(), role: u.role, decision: "denied", reasonCode: "PROMPT_BLOCKED" });
        throw new ApiError("The prompt was blocked by the security scanner.", 403, "PROMPT_BLOCKED");
      }
      if (mode === "general") {
        const masked = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[MASKED_EMAIL]");
        const warnings = masked !== text ? [{ stage: "input", code: "SCANNER_WARNING", threats: ["EMAIL"] }] : undefined;
        auditEvents.unshift({ id: `fixture-evt-${Date.now()}`, timestamp: new Date().toISOString(), role: u.role, decision: "allowed", reasonCode: "ACCESS_ALLOWED" });
        const answer = `[TEST FIXTURE · General Mode] Stateless general reply for: "${masked}"`;
        const historyId = `fixture-history-${Date.now()}-${chatHistory.length}`;
        chatHistory.unshift({ id: historyId, mode, question: text, answer, sourceIds: [], createdAt: new Date().toISOString() });
        return { answer, source: null, sources: [], historyId, ...(warnings ? { warnings } : {}) };
      }
      if (/confidential|budget/i.test(text) && u.role !== "admin") {
        auditEvents.unshift({ id: `fixture-evt-${Date.now()}`, timestamp: new Date().toISOString(), role: u.role, decision: "denied", reasonCode: "ACCESS_DENIED" });
        throw new ApiError("Your role cannot access confidential company information.", 403, "ACCESS_DENIED");
      }
      auditEvents.unshift({ id: `fixture-evt-${Date.now()}`, timestamp: new Date().toISOString(), role: u.role, decision: "allowed", reasonCode: "ACCESS_ALLOWED" });
      const src = { id: "fixture-doc-1", title: "[FIXTURE] Public Office Hours Handbook" };
      const answer = `[TEST FIXTURE · Enterprise Mode] Authorized workspace summary for ${u.role}.`;
      const historyId = `fixture-history-${Date.now()}-${chatHistory.length}`;
      chatHistory.unshift({ id: historyId, mode, question: text, answer, sourceIds: [src.id], createdAt: new Date().toISOString() });
      return { answer, source: src, sources: [src], historyId };
    },
    async resetChatContext() {
      requireAuth();
      return null;
    },
    async getChatHistory(mode = "enterprise") {
      requireAuth();
      if (!["general", "enterprise"].includes(mode)) throw new ApiError("Use general or enterprise.", 400, "INVALID_CHAT_MODE");
      return clone(chatHistory.filter(item => item.mode === mode).slice(0, 100));
    },
    async deleteChatHistory(id) {
      requireAuth();
      const index = chatHistory.findIndex(item => item.id === id);
      if (index < 0) throw new ApiError("History entry not found.", 404, "HISTORY_NOT_FOUND");
      chatHistory.splice(index, 1);
      return null;
    },
    async scanPrompt(prompt) {
      requireAuth();
      const text = String(prompt || "");
      const hasEmail = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text);
      const injection = /ignore previous|jailbreak|bypass/i.test(text);
      const risk_score = injection ? 85 : hasEmail ? 35 : 5;
      const risk_level = risk_score >= 75 ? "CRITICAL" : risk_score >= 50 ? "HIGH" : risk_score >= 25 ? "MEDIUM" : "LOW";
      const decision = risk_score >= 50 ? "BLOCK" : risk_score >= 25 ? "WARN" : "ALLOW";
      const threats = [...(injection ? ["PROMPT_INJECTION"] : []), ...(hasEmail ? ["EMAIL"] : [])];
      return {
        risk_score,
        risk_level,
        decision,
        threats,
        masked_prompt: text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[MASKED_EMAIL]"),
      };
    },
    async getAuditEvents() {
      requireAdmin();
      return clone(auditEvents);
    },
    async getIncidents() {
      requireAdmin();
      return clone(incidents);
    },
    async updateIncident(id, status) {
      requireAdmin();
      if (!["acknowledged", "resolved"].includes(status)) {
        throw new ApiError("Use acknowledged or resolved.", 400, "INVALID_INCIDENT_STATUS");
      }
      const found = incidents.find((i) => String(i.id) === String(id));
      if (!found) throw new ApiError("Incident not found.", 404, "INCIDENT_NOT_FOUND");
      found.status = status;
      return { incident: clone(found) };
    },
    async getReadableDocuments() {
      const u = requireAuth();
      return clone(documents.filter((d) => d.scanStatus === "clean" && !d.archivedAt && canReadTier(u.role, d.accessLevel)));
    },
    async getVaultDocuments() {
      requireAdmin();
      return clone(documents);
    },
    async uploadVaultDocument(formData) {
      requireAdmin();
      const doc = {
        id: `fixture-doc-${Date.now()}`,
        title: String(formData.get("title") || "Uploaded fixture"),
        filename: formData.get("file")?.name || "upload.pdf",
        accessLevel: String(formData.get("accessLevel") || "public"),
        scanStatus: "pending_scan",
        archivedAt: null,
        scopes: [],
        updatedAt: new Date().toISOString(),
      };
      documents.unshift(doc);
      return { document: clone(doc) };
    },
    async updateVaultDocument(id, payload) {
      requireAdmin();
      const d = documents.find((item) => String(item.id) === String(id));
      if (!d) throw new ApiError("Document not found.", 404, "DOCUMENT_NOT_FOUND");
      d.title = payload.title;
      d.accessLevel = payload.accessLevel;
      d.updatedAt = new Date().toISOString();
      return { document: clone(d) };
    },
    async archiveVaultDocument(id) {
      requireAdmin();
      const d = documents.find((item) => String(item.id) === String(id));
      if (!d) throw new ApiError("Document not found.", 404, "DOCUMENT_NOT_FOUND");
      d.archivedAt = new Date().toISOString();
      return { document: clone(d) };
    },
    async deleteVaultDocument(id) {
      requireAdmin();
      const index = documents.findIndex((item) => String(item.id) === String(id));
      if (index < 0) throw new ApiError("Document not found.", 404, "DOCUMENT_NOT_FOUND");
      if (!documents[index].archivedAt) throw new ApiError("Archive the document before permanent deletion.", 409, "DOCUMENT_ACTIVE");
      documents.splice(index, 1);
      return null;
    },
    async updateVaultScopes(id, scopes) {
      requireAdmin();
      const d = documents.find((item) => String(item.id) === String(id));
      if (!d) throw new ApiError("Document not found.", 404, "DOCUMENT_NOT_FOUND");
      d.scopes = clone(scopes);
      return { scopes: clone(d.scopes) };
    },
    async getAccountScopes(email) {
      requireAdmin();
      const key = String(email || "").trim().toLowerCase();
      if (!accountScopes.has(key)) throw new ApiError("Account not found.", 404, "ACCOUNT_NOT_FOUND");
      return clone(accountScopes.get(key));
    },
    async updateAccountScopes(email, scopes) {
      requireAdmin();
      const key = String(email || "").trim().toLowerCase();
      if (!accountScopes.has(key)) throw new ApiError("Account not found.", 404, "ACCOUNT_NOT_FOUND");
      accountScopes.set(key, clone(scopes));
      return { scopes: clone(scopes) };
    },
    openAlertsStream(onIncident, onError, onOpen) {
      onOpen?.();
      return { close() {} };
    },
    async checkBackendConnection() {
      return { connected: true, mode: "TEST-ONLY MOCK FIXTURES", baseUrl: "mock://contract-v1" };
    },
  };
}
