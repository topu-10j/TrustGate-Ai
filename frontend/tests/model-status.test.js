import test from "node:test";
import assert from "node:assert/strict";
import { buildFiveModelStatuses } from "../src/utils/modelStatus.js";

const configuration = [
  { modelId: "injection_jailbreak", mandatory: false, configured: true },
  { modelId: "phishing", mandatory: false, configured: true },
  { modelId: "behavioral", mandatory: false, configured: false },
  { modelId: "dlp", mandatory: true, configured: true },
  { modelId: "document_rag", mandatory: true, configured: true },
];

test("only configured models with an explicit ready probe are marked READY", () => {
  const statuses = buildFiveModelStatuses(configuration, { models: [
    { modelId: "injection_jailbreak", status: "ready", modelVersion: "v4", latencyMs: 2 },
    { modelId: "phishing", status: "starting", modelVersion: "v1", latencyMs: 3 },
    { modelId: "behavioral", status: "ready", modelVersion: "v1", latencyMs: 4 },
    { modelId: "dlp", status: "ready", modelVersion: "v1", latencyMs: 5 },
    { modelId: "document_rag", status: "unavailable" },
  ] });
  assert.equal(statuses.find((model) => model.model_id === "injection_jailbreak").status, "ready");
  assert.equal(statuses.find((model) => model.model_id === "phishing").status, "unavailable");
  assert.equal(statuses.find((model) => model.model_id === "behavioral").status, "unconfigured");
  assert.equal(statuses.find((model) => model.model_id === "dlp").status, "ready");
  assert.equal(statuses.find((model) => model.model_id === "document_rag").status, "unavailable");
});

test("DLP and Document/RAG remain mandatory even when backend metadata is incomplete", () => {
  const statuses = buildFiveModelStatuses([], { models: [] });
  assert.equal(statuses.find((model) => model.model_id === "dlp").mandatory, true);
  assert.equal(statuses.find((model) => model.model_id === "document_rag").mandatory, true);
  assert.equal(statuses.find((model) => model.model_id === "phishing").mandatory, false);
});

test("missing configuration or health records cannot be promoted to READY", () => {
  const statuses = buildFiveModelStatuses(
    [{ modelId: "dlp", configured: true, mandatory: true }],
    { models: [{ modelId: "dlp", status: "healthy", modelVersion: "v1", latencyMs: 1 }] },
  );
  assert.equal(statuses.find((model) => model.model_id === "dlp").status, "unavailable");
  assert.equal(statuses.find((model) => model.model_id === "dlp").model_version, null);
  assert.equal(statuses.find((model) => model.model_id === "phishing").status, "unconfigured");
});

test("unknown and duplicate model IDs are never displayed as trusted services", () => {
  const statuses = buildFiveModelStatuses(
    [
      { modelId: "unknown-model", configured: true },
      { modelId: "dlp", configured: true, mandatory: true },
      { modelId: "dlp", configured: true, mandatory: true },
    ],
    { models: [
      { modelId: "unknown-model", status: "ready" },
      { modelId: "dlp", status: "ready", modelVersion: "dlp-v1", latencyMs: 4 },
    ] },
  );
  assert.equal(statuses.length, 5);
  assert.equal(statuses.find((model) => model.model_id === "dlp").status, "unavailable");
  assert.equal(statuses.find((model) => model.model_id === "phishing").status, "unconfigured");
});
