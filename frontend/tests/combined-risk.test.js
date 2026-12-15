import test from "node:test";
import assert from "node:assert/strict";
import {
  combinedRiskDisplayDecision,
  hasUnavailableMandatoryModel,
  isCombinedRiskValid,
} from "../src/utils/combinedRisk.js";

const inputWithDlp = (overrides = {}, decision = "ALLOW") => ({
  schemaVersion: "1.0",
  decision,
  stages: [{
    stage: "input",
    decision: "ALLOW",
    reason: "NO_SIGNAL",
    models: [
      { modelId: "dlp", mandatory: true, status: "ok" },
      { modelId: "phishing", mandatory: false, status: "ok" },
    ],
    ...overrides,
  }],
});

test("mandatory model outage never displays an ALLOW or safe decision", () => {
  const security = inputWithDlp({
    decision: "REVIEW",
    reason: "MANDATORY_UNAVAILABLE",
    models: [{ modelId: "dlp", mandatory: true, status: "unavailable" }],
  });
  assert.equal(hasUnavailableMandatoryModel(security), true);
  assert.equal(combinedRiskDisplayDecision(security), "MANDATORY INSPECTION UNAVAILABLE");
});

test("advisory model outage preserves the backend aggregate decision when DLP is ready", () => {
  const security = inputWithDlp({
    decision: "WARN",
    reason: "ADVISORY_SIGNAL",
    models: [
      { modelId: "dlp", mandatory: true, status: "ok" },
      { modelId: "phishing", mandatory: false, status: "unavailable" },
    ],
  }, "WARN");
  assert.equal(hasUnavailableMandatoryModel(security), false);
  assert.equal(combinedRiskDisplayDecision(security), "WARN");
});

test("missing mandatory DLP is fail-closed even if the backend says ALLOW", () => {
  const security = inputWithDlp({ models: [{ modelId: "phishing", mandatory: false, status: "ok" }] });
  assert.equal(hasUnavailableMandatoryModel(security), true);
  assert.equal(combinedRiskDisplayDecision(security), "MANDATORY INSPECTION UNAVAILABLE");
});

test("missing mandatory Document/RAG is fail-closed during retrieval and document stages", () => {
  for (const stage of ["retrieval", "document"]) {
    const security = {
      schemaVersion: "1.0",
      decision: "ALLOW",
      stages: [{
        stage,
        decision: "ALLOW",
        reason: "NO_SIGNAL",
        models: [{ modelId: "dlp", mandatory: true, status: "ok" }],
      }],
    };
    assert.equal(combinedRiskDisplayDecision(security), "MANDATORY INSPECTION UNAVAILABLE");
  }
});

test("mandatory model marked advisory or unavailable is never treated as ready", () => {
  const security = inputWithDlp({ models: [{ modelId: "dlp", mandatory: false, status: "ok" }] });
  assert.equal(combinedRiskDisplayDecision(security), "MANDATORY INSPECTION UNAVAILABLE");
});

test("malformed or missing Combined Risk metadata is UNKNOWN, never ALLOW", () => {
  assert.equal(combinedRiskDisplayDecision(null), "UNKNOWN");
  assert.equal(combinedRiskDisplayDecision({ schemaVersion: "2.0", decision: "ALLOW", stages: [] }), "UNKNOWN");
  assert.equal(combinedRiskDisplayDecision({ schemaVersion: "1.0", decision: "ALLOW", stages: [] }), "UNKNOWN");
  assert.equal(combinedRiskDisplayDecision({ schemaVersion: "1.0", decision: "ALLOW", stages: [{ stage: "input", decision: "ALLOW", reason: "NO_SIGNAL" }] }), "UNKNOWN");
});

test("rejects unknown model IDs, duplicate model IDs, and unknown statuses", () => {
  assert.equal(isCombinedRiskValid(inputWithDlp({ models: [{ modelId: "unknown", mandatory: true, status: "ok" }] })), false);
  assert.equal(isCombinedRiskValid(inputWithDlp({ models: [
    { modelId: "dlp", mandatory: true, status: "ok" },
    { modelId: "dlp", mandatory: true, status: "ok" },
  ] })), false);
  assert.equal(isCombinedRiskValid(inputWithDlp({ models: [{ modelId: "dlp", mandatory: true, status: "healthy" }] })), false);
});

test("validates optional model fields and findings against the shared contract", () => {
  const valid = inputWithDlp({ models: [{
    modelId: "dlp",
    mandatory: true,
    status: "ok",
    modelVersion: "dlp-v1",
    riskScore: 12,
    latencyMs: 2.5,
    disposition: "allow",
    findings: [{ type: "SENSITIVE_DATA", confidence: 0.9 }],
  }] });
  assert.equal(isCombinedRiskValid(valid), true);
  assert.equal(isCombinedRiskValid(inputWithDlp({ models: [{
    modelId: "dlp", mandatory: true, status: "ok", extra: "not-in-contract",
  }] })), false);
  assert.equal(isCombinedRiskValid(inputWithDlp({ models: [{
    modelId: "dlp", mandatory: true, status: "ok", findings: [{ type: "HTML", confidence: 0.9 }],
  }] })), false);
  assert.equal(isCombinedRiskValid(inputWithDlp({ models: [{
    modelId: "dlp", mandatory: true, status: "ok", riskScore: 101,
  }] })), false);
});
