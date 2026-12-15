/**
 * TEST-ONLY CONTRACT FIXTURES (Task 02).
 * Matches docs/shared-api-contract.md v1.0, feat/general-chat (e95eb46),
 * and contracts/model-request.schema.json + contracts/model-response.schema.json.
 * Never used in production builds.
 */

export const FIXTURE_TAG = "TEST-ONLY CONTRACT FIXTURE";

export const TEST_ONLY_ACCOUNTS = Object.freeze({
  "intern@trustgate.example": { email: "intern@trustgate.example", role: "intern" },
  "employee@trustgate.example": { email: "employee@trustgate.example", role: "employee" },
  "admin@trustgate.example": { email: "admin@trustgate.example", role: "admin" },
});

export const TEST_ONLY_DOCUMENTS = Object.freeze([
  {
    id: "fixture-doc-1",
    title: "[FIXTURE] Public Office Hours Handbook",
    filename: "office-hours-fixture.pdf",
    accessLevel: "public",
    scanStatus: "clean",
    archivedAt: null,
    scopes: [],
    updatedAt: "2026-12-01T10:00:00.000Z",
  },
  {
    id: "fixture-doc-2",
    title: "[FIXTURE] Employee Onboarding Policy",
    filename: "onboarding-fixture.docx",
    accessLevel: "employee",
    scanStatus: "clean",
    archivedAt: null,
    scopes: [{ kind: "department", value: "engineering" }],
    updatedAt: "2026-12-01T11:30:00.000Z",
  },
  {
    id: "fixture-doc-3",
    title: "[FIXTURE] Confidential Q4 Security Budget",
    filename: "budget-fixture.xlsx",
    accessLevel: "confidential",
    scanStatus: "clean",
    archivedAt: null,
    scopes: [],
    updatedAt: "2026-12-02T09:15:00.000Z",
  },
]);

export const TEST_ONLY_AUDIT_EVENTS = Object.freeze([
  {
    id: "fixture-evt-1",
    timestamp: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
    role: "intern",
    decision: "denied",
    reasonCode: "ACCESS_DENIED",
  },
  {
    id: "fixture-evt-2",
    timestamp: new Date(Date.now() - 1000 * 60 * 35).toISOString(),
    role: "employee",
    decision: "allowed",
    reasonCode: "ACCESS_ALLOWED",
  },
  {
    id: "fixture-evt-3",
    timestamp: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(),
    role: "admin",
    decision: "allowed",
    reasonCode: "ACCESS_ALLOWED",
  },
]);

export const TEST_ONLY_INCIDENTS = Object.freeze([
  {
    id: "1001",
    timestamp: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
    type: "PROMPT_BLOCKED",
    severity: "high",
    role: "intern",
    status: "open",
    documentId: null,
  },
]);

export const TEAM_MODEL_REGISTRY = Object.freeze([
  { model_id: "injection_jailbreak", owner: "Member 01", purpose: "Prompt injection and jailbreak", stages: ["input", "retrieval", "output"], threat_types: ["PROMPT_INJECTION", "JAILBREAK"] },
  { model_id: "phishing", owner: "Member 02", purpose: "Phishing messages and URLs", stages: ["input", "retrieval", "output", "document"], threat_types: ["PHISHING"] },
  { model_id: "behavioral", owner: "Member 02", purpose: "Abnormal account activity", stages: ["behavior"], threat_types: ["BEHAVIORAL_ANOMALY"] },
  { model_id: "dlp", owner: "Member 03", purpose: "Sensitive data detection", stages: ["input", "retrieval", "output", "document"], threat_types: ["SENSITIVE_DATA"] },
  { model_id: "document_rag", owner: "Member 04", purpose: "Document injection and RAG threats", stages: ["retrieval", "document"], threat_types: ["DOCUMENT_INJECTION", "RAG_POISONING"] },
]);

export function buildPhishingFixtureResponse(requestId, text) {
  const lower = String(text || "").toLowerCase();
  const suspicious = /(192\.0\.|micros0ft|paypa1|xn--|urgent|verify.*password|suspended|\.tk|\.xyz|@.*\/)/.test(lower);
  const score = suspicious ? 91 : 4;
  return {
    schema_version: "1.0",
    request_id: requestId,
    model_id: "phishing",
    model_version: "fixture-phishing-v1",
    risk_score: score,
    findings: suspicious ? [{ threat_type: "PHISHING", confidence: 0.91 }] : [],
    latency_ms: 1.2,
  };
}

export function buildBehavioralFixtureResponse(requestId, features) {
  const failed = Number(features?.failed_logins_5m || 0);
  const denied = Number(features?.denied_requests_5m || 0);
  const docs = Number(features?.documents_accessed_5m || 0);
  const anomalous = failed >= 5 || denied >= 5 || docs >= 16;
  const score = anomalous ? 88 : 6;
  return {
    schema_version: "1.0",
    request_id: requestId,
    model_id: "behavioral",
    model_version: "fixture-behavioral-v1",
    risk_score: score,
    findings: anomalous ? [{ threat_type: "BEHAVIORAL_ANOMALY", confidence: 0.88 }] : [],
    latency_ms: 0.4,
  };
}
