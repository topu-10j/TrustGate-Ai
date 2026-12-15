import axios from "axios";
import { createMockApi } from "./mockApi.js";
import { buildLoginPayload, buildVerificationFields, validOrganizationSlug } from "../utils/authPayloads.js";

const rawApiBaseUrl = typeof import.meta.env !== "undefined" ? import.meta.env.VITE_API_BASE_URL : globalThis?.process?.env?.VITE_API_BASE_URL;
const isDevEnv = typeof import.meta.env !== "undefined" ? Boolean(import.meta.env.DEV) : false;
const rawUseMockApi = typeof import.meta.env !== "undefined" ? import.meta.env.VITE_USE_MOCK_API : globalThis?.process?.env?.VITE_USE_MOCK_API;
const rawGeneralChatFlag = typeof import.meta.env !== "undefined" ? import.meta.env.VITE_ENABLE_GENERAL_CHAT_MODE : globalThis?.process?.env?.VITE_ENABLE_GENERAL_CHAT_MODE;

// Keep both local origins on 127.0.0.1. Auth is cookie-based; never persist tokens in JS.
export const API_BASE_URL = (rawApiBaseUrl ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
// Mock mode is strictly non-production and opt-in only.
export const IS_MOCK_MODE = Boolean(isDevEnv && rawUseMockApi === "true");
export const API_MODE = IS_MOCK_MODE ? "test-only mock" : "real backend";
// General and Enterprise modes are supported by the approved backend contract; opt out only explicitly.
export const GENERAL_CHAT_MODE_ENABLED = rawGeneralChatFlag !== "false";
export const client = axios.create({ baseURL: API_BASE_URL, timeout: 20000, withCredentials: true });

export class ApiError extends Error {
  constructor(message, status, code, details, retryAfter = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfter = retryAfter;
  }
}
const mockAdapter = IS_MOCK_MODE ? createMockApi({ ApiError }) : null;

function errorFrom(error) {
  if (!axios.isAxiosError(error)) return error;
  if (error.response) {
    const { status, data, headers } = error.response;
    const message = typeof data?.message === "string" ? data.message : typeof data?.error === "string" ? data.error : typeof data?.error?.message === "string" ? data.error.message : `Backend error (${status}).`;
    const retryAfter = typeof headers?.get === "function" ? headers.get("retry-after") : headers?.["retry-after"] ?? headers?.["Retry-After"] ?? null;
    return new ApiError(message, status, data?.code || data?.error?.code, data, retryAfter);
  }
  return new ApiError(error.code === "ECONNABORTED" ? "The backend request timed out. Try again." : "Cannot reach TrustGate backend at " + API_BASE_URL + ". Check that it is running.");
}
async function request(method, url, options = {}) {
  try {
    const response = await client.request({ method, url, data: options.data, params: options.params, signal: options.signal, headers: options.headers });
    if (response.status === 204 || response.data == null || response.data === "") return null;
    return response.data;
  } catch (error) { if (axios.isCancel(error)) throw error; throw errorFrom(error); }
}

function isAbortSignal(value) { return Boolean(value && typeof value === "object" && "aborted" in value && "addEventListener" in value); }
export const login = (email, password, verificationOrSignal, organizationOrSignal, maybeSignal) => {
  const signal = isAbortSignal(verificationOrSignal) ? verificationOrSignal : isAbortSignal(organizationOrSignal) ? organizationOrSignal : maybeSignal;
  const verification = isAbortSignal(verificationOrSignal) ? undefined : verificationOrSignal;
  const organization = typeof organizationOrSignal === "string" ? organizationOrSignal : undefined;
  if (organization && !validOrganizationSlug(organization)) throw new ApiError("Enter a valid organization slug.");
  let data;
  try { data = buildLoginPayload(email, password, verification); }
  catch (error) { throw new ApiError(error.message); }
  return mockAdapter ? mockAdapter.login(email, password, signal) : request("POST", "/api/auth/login", { data, params: organization ? { organization } : undefined, signal });
};
export const getCurrentUser = (signal) => mockAdapter ? mockAdapter.getCurrentUser(signal) : request("GET", "/api/auth/me", { signal });
export const logout = (signal) => mockAdapter ? mockAdapter.logout(signal) : request("POST", "/api/auth/logout", { signal });

export const sendChat = async (message, modeOrSignal, maybeSignal) => {
  const mode = typeof modeOrSignal === "string" ? modeOrSignal : undefined;
  const signal = typeof modeOrSignal === "string" ? maybeSignal : modeOrSignal;
  if (mockAdapter) return mockAdapter.sendChat(message, mode || "enterprise", signal);
  const payload = mode ? { message, mode } : { message };
  const data = await request("POST", "/api/chat", { data: payload, signal });
  if (typeof data?.answer !== "string") throw new ApiError("TrustGate returned no chat answer.");
  return data;
};



// Persistent chat history: the backend enforces ownership and rechecks source permissions.
export async function getChatHistoryPage(mode = "enterprise", { limit = 25, cursor = null } = {}, signal) {
  if (!["general", "enterprise"].includes(mode)) throw new ApiError("Invalid chat mode.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new ApiError("History page size must be between 1 and 100.");
  if (cursor !== null && (typeof cursor !== "string" || !/^[A-Za-z0-9_-]{1,180}$/.test(cursor))) throw new ApiError("Invalid history cursor.");
  if (mockAdapter) {
    const history = await mockAdapter.getChatHistory(mode, signal);
    return { history: history.slice(0, limit), nextCursor: null };
  }
  const data = await request("GET", "/api/chat/history", { params: { mode, limit, ...(cursor ? { cursor } : {}) }, signal });
  if (!Array.isArray(data?.history)) throw new ApiError("TrustGate returned an invalid chat history.");
  return { history: data.history, nextCursor: typeof data.nextCursor === "string" ? data.nextCursor : null };
}
// Compatibility helper for callers that only need the first legacy page.
export async function getChatHistory(mode = "enterprise", signal) {
  const page = await getChatHistoryPage(mode, { limit: 100 }, signal);
  return page.history;
}
export const deleteChatHistory = (id, signal) => mockAdapter ? mockAdapter.deleteChatHistory(id, signal) : request("DELETE", `/api/chat/history/${encodeURIComponent(id)}`, { signal });

// Admin user and role APIs. Version values are mandatory for every mutation.
export async function getAdminUsers(after = "", signal, filters = {}) {
  const params = { ...(after ? { after } : {}), ...(filters.search ? { search: String(filters.search).slice(0, 100) } : {}), ...(filters.role ? { role: filters.role } : {}), ...(filters.status ? { status: filters.status } : {}), ...(filters.limit ? { limit: filters.limit } : {}) };
  if (params.status && !["active", "suspended"].includes(params.status)) throw new ApiError("Invalid account status filter.");
  if (params.limit && (!Number.isInteger(params.limit) || params.limit < 1 || params.limit > 100)) throw new ApiError("User page size must be between 1 and 100.");
  const data = await request("GET", "/api/admin/users", { params, signal });
  if (!Array.isArray(data?.users)) throw new ApiError("TrustGate returned an invalid user list.");
  return { users: data.users, nextAfter: typeof data.nextAfter === "string" ? data.nextAfter : null };
}
export const listAdminUsers = (filters = {}, signal) => getAdminUsers(filters.after || "", signal, filters);
export async function getAdminUserByEmail(email, signal) {
  const target = String(email || "").trim().toLowerCase();
  let after = "";
  for (;;) {
    const page = await getAdminUsers(after, signal);
    const match = page.users.find(user => String(user.email).toLowerCase() === target);
    if (match) return match;
    if (!page.nextAfter || page.nextAfter === after) return null;
    after = page.nextAfter;
  }
}
export async function createAdminUser({ email, password, role }, signal) {
  if (typeof password !== "string" || password.length < 16) throw new ApiError("New account passwords must contain at least 16 characters.");
  return request("POST", "/api/admin/users", { data: { email, password, role }, signal });
}
export const updateAdminUser = (email, patch, signal) => {
  if (!Number.isInteger(patch?.version) || patch.version < 0) throw new ApiError("Reload the account and provide its current version.");
  return request("PATCH", `/api/admin/users/${encodeURIComponent(email)}`, { data: patch, signal });
};
export const resetAdminUserPassword = (email, version, password, signal) => {
  if (!Number.isInteger(version) || version < 0) throw new ApiError("Reload the account and provide its current version.");
  if (typeof password !== "string" || password.length < 16) throw new ApiError("Reset passwords must contain at least 16 characters.");
  return request("POST", `/api/admin/users/${encodeURIComponent(email)}/password-reset`, { data: { version, password }, signal });
};
export async function getAdminRoles(signal) {
  const data = await request("GET", "/api/admin/roles", { signal });
  if (!Array.isArray(data?.roles) || !Array.isArray(data?.permissions)) throw new ApiError("TrustGate returned an invalid role list.");
  return { roles: data.roles, permissions: data.permissions };
}
export const createAdminRole = (name, permissions, signal) => request("POST", "/api/admin/roles", { data: { name, permissions }, signal });
export const updateAdminRole = (name, version, permissions, signal) => {
  if (!Number.isInteger(version) || version < 0) throw new ApiError("Reload the role and provide its current version.");
  return request("PATCH", `/api/admin/roles/${encodeURIComponent(name)}`, { data: { version, permissions }, signal });
};

// MFA secrets and recovery codes are held only by the calling component in memory.
export async function getMfaStatus(signal) {
  const data = await request("GET", "/api/auth/mfa/status", { signal });
  if (typeof data?.enabled !== "boolean" || typeof data?.enrollmentPending !== "boolean" || !Number.isInteger(data?.recoveryCodesRemaining)) throw new ApiError("TrustGate returned an invalid MFA status.");
  return data;
}
export const regenerateMfaRecoveryCodes = (password, otp, signal) => {
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) throw new ApiError("Enter the current six-digit authenticator code.");
  return request("POST", "/api/auth/mfa/recovery-codes", { data: { password, otp }, signal });
};
export const startMfaEnrollment = (password, signal) => request("POST", "/api/auth/mfa/start", { data: { password }, signal });
export const confirmMfaEnrollment = (password, otp, signal) => {
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) throw new ApiError("Enter the six-digit authenticator code.");
  return request("POST", "/api/auth/mfa/confirm", { data: { password, otp }, signal });
};
export const disableMfa = (password, verification, signal) => {
  let fields;
  try { fields = buildVerificationFields(verification); }
  catch (error) { throw new ApiError(error.message); }
  return request("POST", "/api/auth/mfa/disable", { data: { password, ...fields }, signal });
};
export async function getWorkspaces(signal) {
  const data = await request("GET", "/api/workspaces", { signal });
  if (!Array.isArray(data?.workspaces)) throw new ApiError("TrustGate returned an invalid workspace list.");
  return data.workspaces;
}
export async function getWorkspaceMembers(slug, after = "", signal, filters = {}) {
  if (!validOrganizationSlug(slug)) throw new ApiError("Enter a valid workspace slug.");
  const params = { ...(after ? { after } : {}), ...(filters.search ? { search: String(filters.search).slice(0, 100) } : {}), ...(filters.role ? { role: filters.role } : {}), ...(filters.status ? { status: filters.status } : {}), ...(filters.limit ? { limit: filters.limit } : {}) };
  if (params.status && !["active", "suspended"].includes(params.status)) throw new ApiError("Invalid member status filter.");
  if (params.limit && (!Number.isInteger(params.limit) || params.limit < 1 || params.limit > 100)) throw new ApiError("Member page size must be between 1 and 100.");
  const data = await request("GET", `/api/workspaces/${encodeURIComponent(slug)}/members`, { params, signal });
  if (!Array.isArray(data?.users)) throw new ApiError("TrustGate returned an invalid workspace member list.");
  return { users: data.users, nextAfter: typeof data.nextAfter === "string" ? data.nextAfter : null };
}
export const createWorkspaceMember = (slug, payload, signal) => {
  if (!validOrganizationSlug(slug)) throw new ApiError("Enter a valid workspace slug.");
  if (typeof payload?.password !== "string" || payload.password.length < 16) throw new ApiError("New account passwords must contain at least 16 characters.");
  return request("POST", `/api/workspaces/${encodeURIComponent(slug)}/members`, { data: payload, signal });
};
export const updateWorkspaceMember = (slug, email, payload, signal) => {
  if (!validOrganizationSlug(slug)) throw new ApiError("Enter a valid workspace slug.");
  return request("PATCH", `/api/workspaces/${encodeURIComponent(slug)}/members/${encodeURIComponent(email)}`, { data: payload, signal });
};
export const resetWorkspaceMemberPassword = (slug, email, version, password, signal) => {
  if (!validOrganizationSlug(slug)) throw new ApiError("Enter a valid workspace slug.");
  if (!Number.isInteger(version) || version < 0) throw new ApiError("Reload the member and provide the current version.");
  if (typeof password !== "string" || password.length < 16) throw new ApiError("Reset passwords must contain at least 16 characters.");
  return request("POST", `/api/workspaces/${encodeURIComponent(slug)}/members/${encodeURIComponent(email)}/password-reset`, { data: { version, password }, signal });
};
export const updateWorkspace = (slug, name, version, signal) => {
  if (!validOrganizationSlug(slug)) throw new ApiError("Enter a valid workspace slug.");
  if (!Number.isInteger(version) || version < 0) throw new ApiError("Reload the workspace and provide its current version.");
  return request("PATCH", `/api/workspaces/${encodeURIComponent(slug)}`, { data: { name, version }, signal });
};
export const switchOrganization = (organization, password, verification, signal) => {
  if (!validOrganizationSlug(organization)) throw new ApiError("Enter a valid known organization slug.");
  let fields;
  try { fields = buildVerificationFields(verification); }
  catch (error) { throw new ApiError(error.message); }
  return request("POST", "/api/auth/organization", { data: { organization, password, ...fields }, signal });
};

export const resetChatContext = (signal) => mockAdapter ? mockAdapter.resetChatContext(signal) : request("POST", "/api/chat/reset", { signal });
export const scanPrompt = async (prompt, signal) => {
  if (mockAdapter) return mockAdapter.scanPrompt(prompt, signal);
  const data = await request("POST", "/api/security/scan", { data: { prompt }, signal });
  if (!data || typeof data !== "object") throw new ApiError("TrustGate returned an invalid scan result.");
  return data;
};
export const getAuditEvents = async (signal) => {
  if (mockAdapter) return mockAdapter.getAuditEvents(signal);
  const data = await request("GET", "/api/audit", { signal });
  if (!Array.isArray(data?.events)) throw new ApiError("TrustGate returned an invalid audit log.");
  return data.events;
};
export const getIncidents = async (signal) => {
  if (mockAdapter) return mockAdapter.getIncidents(signal);
  const data = await request("GET", "/api/security/incidents", { signal });
  if (!Array.isArray(data?.incidents)) throw new ApiError("TrustGate returned an invalid incidents response.");
  return data.incidents;
};
export const updateIncident = (id, status, signal) => {
  if (!["acknowledged", "resolved"].includes(status)) throw new ApiError("Incident status must be acknowledged or resolved.");
  return mockAdapter ? mockAdapter.updateIncident(id, status, signal) : request("PATCH", `/api/security/incidents/${encodeURIComponent(id)}`, { data: { status }, signal });
};
export async function getSecurityModels(signal) {
  const data = await request("GET", "/api/security/models", { signal });
  if (!Array.isArray(data?.models)) throw new ApiError("TrustGate returned an invalid model configuration.");
  return data.models;
}
export async function getSecurityModelsHealth(signal) {
  const data = await request("GET", "/api/security/models/health", { signal });
  if (!Array.isArray(data?.models) || typeof data.enabled !== "boolean") throw new ApiError("TrustGate returned an invalid model health response.");
  return data;
}
export const getReadableDocuments = async (signal) => {
  if (mockAdapter) return mockAdapter.getReadableDocuments(signal);
  const data = await request("GET", "/api/documents", { signal });
  return Array.isArray(data?.documents) ? data.documents : Array.isArray(data) ? data : [];
};
export const getVaultDocuments = async (signal) => {
  if (mockAdapter) return mockAdapter.getVaultDocuments(signal);
  const data = await request("GET", "/api/vault/documents", { signal });
  return Array.isArray(data?.documents) ? data.documents : Array.isArray(data) ? data : [];
};
export const uploadVaultDocument = (formData, signal) => mockAdapter ? mockAdapter.uploadVaultDocument(formData, signal) : request("POST", "/api/vault/documents", { data: formData, signal });
export const updateVaultDocument = (id, payload, signal) => mockAdapter ? mockAdapter.updateVaultDocument(id, payload, signal) : request("PATCH", `/api/vault/documents/${encodeURIComponent(id)}`, { data: payload, signal });
export const archiveVaultDocument = (id, signal) => mockAdapter ? mockAdapter.archiveVaultDocument(id, signal) : request("POST", `/api/vault/documents/${encodeURIComponent(id)}/archive`, { signal });
export const updateVaultScopes = (id, scopes, version, signal) => {
  // The current backend accepts an optional current scopeVersion as `version`.
  const payload = { scopes, ...(Number.isInteger(version) ? { version } : {}) };
  return mockAdapter ? mockAdapter.updateVaultScopes(id, scopes, signal) : request("POST", `/api/vault/documents/${encodeURIComponent(id)}/scopes`, { data: payload, signal });
};
export const deleteVaultDocument = (id, signal) => mockAdapter ? mockAdapter.deleteVaultDocument(id, signal) : request("DELETE", `/api/vault/documents/${encodeURIComponent(id)}`, { signal });
export async function getAccountScopeRecord(email, signal) {
  const data = await request("GET", "/api/admin/account-scopes", { params: { email }, signal });
  if (!Array.isArray(data?.scopes) || !Number.isInteger(data?.version)) throw new ApiError("TrustGate returned an invalid account scope record.");
  return { email: data.email || email, scopes: data.scopes, version: data.version };
}
export async function getAccountScopes(email, signal) {
  if (mockAdapter) return mockAdapter.getAccountScopes(email, signal);
  return (await getAccountScopeRecord(email, signal)).scopes;
}
export const updateAccountScopes = (email, version, scopes, signal) => {
  if (!Number.isInteger(version) || version < 0) throw new ApiError("Reload the account and provide its current version.");
  return mockAdapter ? mockAdapter.updateAccountScopes(email, scopes, signal) : request("POST", "/api/admin/account-scopes", { data: { email, version, scopes }, signal });
};
export function openAlertsStream(onIncident, onError, onOpen, onAuthExpired) {
  if (mockAdapter) return mockAdapter.openAlertsStream(onIncident, onError, onOpen, onAuthExpired);
  // EventSource automatically retries interrupted connections and sends the HttpOnly cookie.
  // A credentialed session probe distinguishes an expired session (401) from a network outage.
  const stream = new EventSource(`${API_BASE_URL}/api/security/alerts`, { withCredentials: true });
  let checkingSession = false;
  let closed = false;
  stream.onopen = () => onOpen?.();
  stream.addEventListener("incident", (event) => {
    try {
      const payload = JSON.parse(event.data);
      onIncident(payload?.incident || payload);
    } catch {
      onError?.(new Error("Received an invalid incident alert."));
    }
  });
  stream.onerror = () => {
    onError?.(new ApiError("Live alert connection interrupted. Reconnecting…"));
    if (checkingSession || closed) return;
    checkingSession = true;
    // EventSource does not expose HTTP status. Probe the protected incident
    // resource to distinguish network loss from revoked incident permission.
    getIncidents().catch(error => {
      if (closed) return;
      if (error.status === 401) { closed = true; stream.close(); onAuthExpired?.(); }
      else if (error.status === 403) { closed = true; stream.close(); onError?.(new ApiError("Incident-stream permission was revoked. The live connection has been closed.", 403, "ACCESS_DENIED", error.details)); }
    }).finally(() => { checkingSession = false; });
  };
  return { close() { closed = true; stream.close(); } };
}
export async function checkBackendConnection(signal) {
  if (mockAdapter) return mockAdapter.checkBackendConnection(signal);
  try { await getCurrentUser(signal); return { connected: true, sessionValid: true, mode: API_MODE, baseUrl: API_BASE_URL }; }
  catch (error) {
    return {
      connected: error.status === 401 || error.status === 403,
      sessionValid: error.status === 401 ? false : error.status === 403 ? true : null,
      mode: API_MODE, baseUrl: API_BASE_URL, error: error.message
    };
  }
}
