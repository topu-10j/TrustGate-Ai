import test from "node:test";
import assert from "node:assert/strict";
import { validateModelResponse } from "../src/utils/modelResponseValidation.js";
import { resolveDevModelEndpoint } from "../src/utils/modelApiConfig.js";

const phishingRequest = {
  schema_version: "1.0",
  request_id: "phish-test-1",
  model_id: "phishing",
  stage: "input",
  input: { text: "https://example.test/login" },
};

const phishingResponse = {
  schema_version: "1.0",
  request_id: "phish-test-1",
  model_id: "phishing",
  model_version: "phishing-v1",
  risk_score: 82,
  findings: [{ threat_type: "PHISHING", confidence: 0.91, start: 8, end: 20 }],
  latency_ms: 2.5,
};

test("accepts a valid phishing response with a bounded text span", () => {
  assert.equal(validateModelResponse(phishingResponse, phishingRequest), phishingResponse);
});

test("rejects a response with a mismatched request ID", () => {
  assert.throws(() => validateModelResponse({ ...phishingResponse, request_id: "other" }, phishingRequest), /shared contract validation/);
});

test("rejects risk scores outside the shared 0-100 integer range", () => {
  assert.throws(() => validateModelResponse({ ...phishingResponse, risk_score: 101 }, phishingRequest), /shared contract validation/);
  assert.throws(() => validateModelResponse({ ...phishingResponse, risk_score: 20.5 }, phishingRequest), /shared contract validation/);
});

test("rejects unknown fields and model-incompatible threat categories", () => {
  assert.throws(() => validateModelResponse({ ...phishingResponse, raw_input: "secret" }, phishingRequest), /shared contract validation/);
  assert.throws(() => validateModelResponse({ ...phishingResponse, findings: [{ threat_type: "JAILBREAK", confidence: 0.9 }] }, phishingRequest), /shared contract validation/);
});

test("rejects incomplete, reversed, and out-of-input spans", () => {
  assert.throws(() => validateModelResponse({ ...phishingResponse, findings: [{ threat_type: "PHISHING", confidence: 0.9, start: 2 }] }, phishingRequest), /shared contract validation/);
  assert.throws(() => validateModelResponse({ ...phishingResponse, findings: [{ threat_type: "PHISHING", confidence: 0.9, start: 8, end: 3 }] }, phishingRequest), /shared contract validation/);
  assert.throws(() => validateModelResponse({ ...phishingResponse, findings: [{ threat_type: "PHISHING", confidence: 0.9, start: 2, end: 200 }] }, phishingRequest), /shared contract validation/);
});

test("rejects text spans on behavioral model findings", () => {
  const request = { schema_version: "1.0", request_id: "behav-1", model_id: "behavioral", stage: "behavior", input: { features: {} } };
  const response = { schema_version: "1.0", request_id: "behav-1", model_id: "behavioral", model_version: "behavioral-v1", risk_score: 60, findings: [{ threat_type: "BEHAVIORAL_ANOMALY", confidence: 0.8, start: 0, end: 1 }], latency_ms: 1 };
  assert.throws(() => validateModelResponse(response, request), /shared contract validation/);
});


test("allows only loopback model endpoints in development", () => {
  assert.equal(resolveDevModelEndpoint(true, "http://127.0.0.1:8001/"), "http://127.0.0.1:8001");
  assert.equal(resolveDevModelEndpoint(true, "http://localhost:8002///"), "http://localhost:8002");
  assert.equal(resolveDevModelEndpoint(true, "http://[::1]:8003"), "http://[::1]:8003");
});

test("disables direct model endpoints outside development and rejects unsafe hosts", () => {
  assert.equal(resolveDevModelEndpoint(false, "http://127.0.0.1:8001"), "");
  assert.equal(resolveDevModelEndpoint(true, "https://models.example.com"), "");
  assert.equal(resolveDevModelEndpoint(true, "javascript:alert(1)"), "");
  assert.equal(resolveDevModelEndpoint(true, "http://user:pass@127.0.0.1:8001"), "");
  assert.equal(resolveDevModelEndpoint(true, "http://127.0.0.1:8001?token=secret"), "");
});
