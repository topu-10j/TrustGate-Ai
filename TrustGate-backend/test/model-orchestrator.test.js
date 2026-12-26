import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { configuredModelOrchestrator, createModelOrchestrator } from "../src/model-orchestrator.js";
import { scannerTimeoutMs } from "../src/scanner.js";
import { createServer } from "../src/server.js";
import { processVaultQueue } from "../src/vault-queue.js";
import { listenForFetch } from "../test-support/http-server.js";

const ids = ["injection_jailbreak", "phishing", "behavioral", "dlp", "document_rag"];
const versions = Object.fromEntries(ids.map(id => [id, id === ids[0] ? "member01-tfidf-v4" : "fixture-v1"]));
const endpoints = Object.fromEntries(ids.map((id, index) => [id, { url: `http://127.0.0.1:${9000 + index}/predict`, version: versions[id] }]));
const features = { requests_5m: 3, failed_logins_5m: 2, denied_requests_5m: 1, documents_accessed_5m: 5 };

function answer(req, overrides = {}, disposition = req.model_id === ids[0] ? "benign" : null) {
  return Response.json({
    schema_version: "1.0", model_id: req.model_id, request_id: req.request_id, model_version: versions[req.model_id],
    risk_score: 0, findings: [], latency_ms: 1, ...overrides
  }, { headers: disposition ? { "X-TrustGate-Decision": disposition } : {} });
}

test("versioned adapters invoke only applicable models and mask Python code-point spans", async () => {
  const seen = [];
  const orchestrator = createModelOrchestrator({ endpoints, async fetchImpl(_url, args) {
    const req = JSON.parse(args.body);
    seen.push(req);
    if (req.model_id === "dlp") {
      return answer(req, { risk_score: 92, findings: [{ threat_type: "SENSITIVE_DATA", confidence: .9, start: 2, end: 5 }] });
    }
    return req.model_id === ids[0] ? answer(req, { risk_score: 100 }, "review") : answer(req);
  } });
  const result = await orchestrator.inspect("input", { text: "😀 abc safe" });
  assert.equal(result.text, "😀 *** safe");
  assert.equal(result.decision, "WARN");
  assert.equal(result.models.find(model => model.modelId === ids[0]).disposition, "review");
  assert.deepEqual(seen.map(req => req.model_id), ["injection_jailbreak", "phishing", "dlp"]);
  assert.equal(new Set(seen.map(req => req.request_id)).size, seen.length);
  await orchestrator.inspect("behavior", { features });
  assert.deepEqual(seen.at(-1).input, { features });
  assert.throws(() => createModelOrchestrator({ endpoints: { dlp: { url: "http://example.invalid/", version: "v1" } } }));
});

test("unlocalized DLP suspicion follows existing risk review threshold without masking", async () => {
  const orchestrator = createModelOrchestrator({ endpoints: { dlp: endpoints.dlp }, async fetchImpl(_url, args) {
    const req = JSON.parse(args.body);
    const riskScore = req.stage === "input" ? 96 : 23;
    return answer(req, { risk_score: riskScore }, riskScore >= 50 ? "review" : null);
  } });

  const input = await orchestrator.inspect("input", { text: "Synthetic harmless input text." });
  assert.equal(input.decision, "REVIEW");
  assert.equal(input.reason, "MANDATORY_REVIEW");
  assert.equal(input.text, "Synthetic harmless input text.");
  assert.equal(input.models.find(model => model.modelId === "dlp").findings.length, 0);

  const output = await orchestrator.inspect("output", { text: "Synthetic harmless output text." });
  assert.equal(output.decision, "WARN");
  assert.equal(output.reason, "ADVISORY_SIGNAL");
  assert.equal(output.text, "Synthetic harmless output text.");
  assert.equal(output.models.find(model => model.modelId === "dlp").findings.length, 0);
});

test("missing, malformed, duplicate, or mismatched mandatory replies fail closed", async () => {
  for (const override of [
    { request_id: "different" }, { model_id: "phishing" }, { model_version: "wrong" }, { risk_score: 101 },
    { findings: [{ threat_type: "SENSITIVE_DATA", confidence: 1, start: 0, end: 500 }] },
    { findings: Array(2).fill({ threat_type: "SENSITIVE_DATA", confidence: 1, start: 0, end: 1 }) }
  ]) {
    const orchestrator = createModelOrchestrator({ endpoints, async fetchImpl(_url, args) {
      const req = JSON.parse(args.body);
      return answer(req, req.model_id === "dlp" ? override : {});
    } });
    assert.equal((await orchestrator.inspect("input", { text: "synthetic" })).reason, "MANDATORY_UNAVAILABLE");
  }
  const duplicate = createModelOrchestrator({ endpoints: { dlp: endpoints.dlp }, async fetchImpl(_url, args) {
    const body = await answer(JSON.parse(args.body)).text();
    return new Response(body.replace('"risk_score":0', '"risk_score":0,"risk_score":0'),
      { headers: { "Content-Type": "application/json" } });
  } });
  assert.equal((await duplicate.inspect("input", { text: "synthetic" })).decision, "REVIEW");
  assert.equal((await createModelOrchestrator().inspect("document", { text: "synthetic" })).reason, "MANDATORY_UNAVAILABLE");
});

test("deadline returns REVIEW and active work remains capped", async () => {
  let started = 0;
  const model = createModelOrchestrator({ endpoints, deadlineMs: 10, maxActive: 1, async fetchImpl() {
    started++;
    await new Promise(resolve => setTimeout(resolve, 45));
    return new Response(null, { status: 500 });
  } });
  const result = await model.inspect("retrieval", { text: "synthetic" });
  assert.equal(result.reason, "MANDATORY_UNAVAILABLE");
  assert.equal(started, 1);
});

test("health requires each advertised stage and rejects a legacy model reply", async () => {
  const seen = [];
  const orchestrator = createModelOrchestrator({ endpoints, async fetchImpl(_url, args) {
    const req = JSON.parse(args.body);
    seen.push([req.model_id, req.stage]);
    if (req.model_id === "document_rag" && req.stage === "document") {
      return Response.json({ model: "Document Security", is_malicious: false, score: 0.01 });
    }
    return answer(req, { latency_ms: req.stage === "output" ? 8 : 1 });
  } });
  const health = Object.fromEntries((await orchestrator.health()).map(model => [model.modelId, model]));
  assert.equal(health.document_rag.status, "unavailable");
  assert.equal(health.dlp.status, "ready");
  assert.equal(health.dlp.latencyMs, 8);
  assert.deepEqual(seen.filter(([id]) => id === "dlp").map(([, stage]) => stage), ["input", "retrieval", "output", "document"]);
  assert.equal((await orchestrator.inspect("document", { text: "Synthetic document." })).reason, "MANDATORY_UNAVAILABLE");
});

test("production requires inspection, while the scanner timeout is bounded", () => {
  assert.throws(() => configuredModelOrchestrator({}, { required: true }), { code: "MODEL_INSPECTION_REQUIRED" });
  assert.equal(configuredModelOrchestrator({}), undefined);
  assert.equal(configuredModelOrchestrator({ TRUSTGATE_COMBINED_AI: "1" }, { required: true })
    .configuration().find(model => model.modelId === "dlp").configured, false);
  assert.equal(scannerTimeoutMs("20000"), 20000);
  for (const value of ["0", "20001", "1e3"]) assert.throws(() => scannerTimeoutMs(value));
});

test("chat enforces deterministic denial and mandatory REVIEW, masks before the provider and reports advisory decisions", async t => {
  let reviewed = false;
  const questions = [];
  const seen = [];
  const orchestrator = createModelOrchestrator({ endpoints, async fetchImpl(_url, args) {
    const req = JSON.parse(args.body);
    seen.push(req);
    if (req.model_id === "dlp" && req.stage === "input") {
      if (reviewed) return answer(req, {}, "review");
      return answer(req, { findings: [{ threat_type: "SENSITIVE_DATA", confidence: .99, start: 0, end: 9 }] });
    }
    return req.model_id === ids[0] ? answer(req, { risk_score: 99 }, "review") : answer(req);
  } });
  const base = await listenForFetch(t, createServer({
    accountSource: "postgres", authenticate: async email => ({ email, role: "admin" }), orchestrator,
    modelActivity: { async record() {}, async features() { return features; } },
    knowledge: { async isChatPaused() { return false; }, async recordPromptBlock() {} },
    scanPrompt: async text => ({ decision: text.includes("blocked") ? "BLOCK" : "ALLOW", masked_prompt: text, threats: [] }),
    async generateGeneral({ question }) { questions.push(question); return "Synthetic response."; }
  }));
  const login = await fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@example.invalid", password: "synthetic" }) });
  const Cookie = login.headers.get("set-cookie").split(";")[0];
  const chat = message => fetch(base + "/api/chat", { method: "POST", headers: { Cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ message, mode: "general" }) });
  assert.equal((await chat("blocked")).status, 403);
  assert.equal(seen.length, 0);
  assert.equal((await (await chat("Synthetic identifier")).json()).security.decision, "WARN");
  assert.deepEqual(questions, ["********* identifier"]);
  assert.deepEqual(seen.find(req => req.stage === "behavior").input, { features });
  reviewed = true;
  const denied = await chat("Synthetic identifier");
  assert.equal(denied.status, 409);
  assert.equal((await denied.json()).code, "MODEL_REVIEW_REQUIRED");
  assert.equal(questions.length, 1);
  const status = await fetch(base + "/api/security/models", { headers: { Cookie } });
  assert.equal((await status.json()).models.length, 5);
});

test("Vault preserves rejection and keeps unresolved mandatory inspections pending", async () => {
  const finished = [], deferred = [];
  const result = await processVaultQueue({
    async pending() { return [{ id: "malware" }, { id: "unavailable" }, { id: "document-block" }]; },
    async finishScan(file, _text, { rejected }) { finished.push([file.id, rejected]); return rejected ? "rejected" : "clean"; },
    async deferScan(file) { deferred.push(file.id); return true; }
  }, async ({ id }) => ({ rejected: id === "malware", text: id }), { orchestrator: {
    async inspect(_stage, { text }) {
      return text === "unavailable" ? { decision: "REVIEW", reason: "MANDATORY_UNAVAILABLE" } : { decision: "BLOCK" };
    }
  } });
  assert.deepEqual(result, { clean: 0, rejected: 2, deferred: 1, unchanged: 0 });
  assert.deepEqual(finished, [["malware", true], ["document-block", true]]);
  assert.deepEqual(deferred, ["unavailable"]);
});

test("Vault completes all windows of a large document when each inspection meets its deadline", { timeout: 40_000 }, async () => {
  const text = Array.from({ length: 60 }, (_, index) => String(index).padStart(800, "x")).join("");
  const inspected = [];
  const counts = await processVaultQueue({
    async pending() { return [{ id: "large-document" }]; },
    async finishScan(_file, extracted, { rejected }) {
      assert.equal(extracted, text);
      assert.equal(rejected, false);
      assert.equal(inspected.length, 60);
      return "clean";
    },
    async deferScan() { return true; }
  }, async () => ({ rejected: false, text }), { orchestrator: {
    async inspect(stage, { text: excerpt }, { signal }) {
      assert.equal(stage, "document");
      await sleep(450, undefined, { signal });
      inspected.push(excerpt);
      return { decision: "ALLOW" };
    }
  } });

  assert.deepEqual(counts, { clean: 1, rejected: 0, unchanged: 0, deferred: 0 });
  assert.deepEqual(inspected, Array.from({ length: 60 }, (_, index) => text.slice(index * 800, index * 800 + 1000)));
});

test("Vault defers deterministic instruction warnings and scanner outages after mandatory clearance", async () => {
  const checked = [], scanned = [], released = [], deferred = [];
  const counts = await processVaultQueue({
    async pending() { return ["warning", "scanner-outage", "clean", "model-outage", "scanner-block"].map(id => ({ id })); },
    async finishScan({ id }) { released.push(id); return "clean"; },
    async deferScan({ id }) { deferred.push(id); return true; }
  }, async ({ id }) => ({ rejected: false, text: id }), {
    orchestrator: {
      async inspect(stage, { text }) {
        checked.push([stage, text]);
        return text === "model-outage" ? { decision: "REVIEW", reason: "MANDATORY_UNAVAILABLE" } : { decision: "ALLOW" };
      }
    },
    async scanInstructions(text) {
      scanned.push(text);
      if (text === "scanner-outage") throw new Error("Unavailable");
      return { decision: text === "scanner-block" ? "BLOCK" : text === "warning" ? "WARN" : "ALLOW",
        threats: text === "warning" ? ["SUSPICIOUS_INSTRUCTION"] : [] };
    }
  });
  assert.deepEqual(counts, { clean: 1, rejected: 0, unchanged: 0, deferred: 4 });
  assert.deepEqual(checked, ["warning", "scanner-outage", "clean", "model-outage", "scanner-block"].map(id => ["document", id]));
  assert.deepEqual(scanned, ["warning", "scanner-outage", "clean", "scanner-block"]);
  assert.deepEqual(released, ["clean"]);
  assert.deepEqual(deferred, ["warning", "scanner-outage", "model-outage", "scanner-block"]);
});

test("enterprise blocks unavailable or suspicious excerpts and revalidates scope before cloud egress", async t => {
  let storeAvailable = false;
  let readable = true;
  let documentFinding = false;
  const sent = [];
  const orchestrator = createModelOrchestrator({ endpoints, async fetchImpl(_url, args) {
    const req = JSON.parse(args.body);
    if (req.model_id === "document_rag" && !storeAvailable) return new Response(null, { status: 503 });
    if (req.model_id === "document_rag" && documentFinding) {
      return answer(req, { risk_score: 95, findings: [{ threat_type: "RAG_POISONING", confidence: .95 }] });
    }
    if (req.stage === "retrieval" && req.model_id === "dlp") {
      return answer(req, { findings: [{ threat_type: "SENSITIVE_DATA", confidence: 1, start: 7, end: 16 }] });
    }
    return answer(req);
  } });
  const base = await listenForFetch(t, createServer({
    organization: "fixture", cloudVaultOrganizations: ["fixture"], accountSource: "postgres",
    authenticate: async email => ({ email, role: "employee" }), orchestrator,
    scanPrompt: async text => ({ decision: "ALLOW", masked_prompt: text, threats: [] }),
    knowledge: {
      async isChatPaused() { return false; },
      async recordIncident() {},
      async search() { return [{ id: "fixture", title: "Manual", body: "Synthetic facts." }]; },
      async sourcesReadable() { return readable; }
    },
    async generateGrounded({ sources }) { sent.push(sources[0].text); return "A synthetic answer."; }
  }));
  const login = await fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "employee@example.invalid", password: "synthetic" }) });
  const Cookie = login.headers.get("set-cookie").split(";")[0];
  const chat = () => fetch(base + "/api/chat", { method: "POST", headers: { Cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ message: "What does the manual say?" }) });
  const unavailable = await chat();
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).code, "MODEL_INSPECTION_UNAVAILABLE");
  assert.deepEqual(sent, []);
  storeAvailable = true;
  documentFinding = true;
  const blocked = await chat();
  assert.equal(blocked.status, 403);
  const blockedBody = await blocked.json();
  assert.equal(blockedBody.code, "MODEL_BLOCKED");
  assert.equal(blockedBody.security.stages.at(-1).reason, "DOCUMENT_THREAT");
  assert.equal(blockedBody.sources, undefined);
  assert.deepEqual(sent, []);
  documentFinding = false;
  readable = false;
  assert.equal((await chat()).status, 403);
  assert.deepEqual(sent, []);
  readable = true;
  assert.equal((await chat()).status, 200);
  assert.deepEqual(sent, ["********* facts."]);
});

test("enterprise applies mandatory model decisions before returning citations or saving history", async t => {
  let outcome = "clear";
  let inspectedStage = "retrieval";
  let searches = 0;
  const generated = [];
  const saved = [];
  const stages = [];
  const orchestrator = createModelOrchestrator({ endpoints, async fetchImpl(_url, args) {
    const req = JSON.parse(args.body);
    stages.push(req.stage);
    if (req.stage === inspectedStage && req.model_id === "dlp") {
      if (outcome === "review") return answer(req, { risk_score: 73 });
      if (outcome === "outage") return new Response(null, { status: 503 });
    }
    if (req.stage === "retrieval" && req.model_id === "document_rag" && outcome === "document-threat") {
      return answer(req, { risk_score: 95, findings: [{ threat_type: "RAG_POISONING", confidence: .95 }] });
    }
    return answer(req);
  } });
  const base = await listenForFetch(t, createServer({
    organization: "fixture", cloudVaultOrganizations: ["fixture"], accountSource: "postgres",
    authenticate: async email => ({ email, role: "employee" }), orchestrator,
    modelActivity: { async record() {}, async features() { return features; } },
    scanPrompt: async text => ({
      decision: outcome === "scanner-block" ? "BLOCK" : "ALLOW", masked_prompt: text, threats: []
    }),
    knowledge: {
      async isChatPaused() { return false; },
      async recordPromptBlock() {},
      async recordIncident() {},
      async search() {
        searches++;
        return [{ id: "manual", title: "Manual", body: "The office opens at nine." }];
      },
      async sourcesReadable() { return outcome !== "revoked"; }
    },
    history: { async save(turn) { saved.push(turn); return "history-fixture"; } },
    async generateGrounded({ sources }) { generated.push(sources); return sources[0].text; }
  }));
  const login = await fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "employee@example.invalid", password: "synthetic" }) });
  const Cookie = login.headers.get("set-cookie").split(";")[0];
  const chat = (message = "When does the office open?") => fetch(base + "/api/chat", {
    method: "POST", headers: { Cookie, "Content-Type": "application/json" }, body: JSON.stringify({ message })
  });

  for (const stage of ["input", "retrieval", "output"]) {
    outcome = "review";
    inspectedStage = stage;
    const previousSearches = searches;
    const previousGenerations = generated.length;
    const res = await chat();
    assert.equal(res.status, 409, stage);
    const body = await res.json();
    assert.equal(body.code, "MODEL_REVIEW_REQUIRED");
    assert.equal(body.security.stages.at(-1).stage, stage);
    assert.equal(body.security.stages.at(-1).reason, "MANDATORY_REVIEW");
    assert.equal(body.sources, undefined);
    assert.equal(searches - previousSearches, stage === "input" ? 0 : 1);
    assert.equal(generated.length - previousGenerations, stage === "output" ? 1 : 0);
    assert.equal(saved.length, 0);
  }

  inspectedStage = "retrieval";
  for (const [fixture, status, code] of [
    ["outage", 503, "MODEL_INSPECTION_UNAVAILABLE"],
    ["document-threat", 403, "MODEL_BLOCKED"],
    ["revoked", 403, "ACCESS_DENIED"],
    ["scanner-block", 403, "PROMPT_BLOCKED"]
  ]) {
    outcome = fixture;
    const previousGenerations = generated.length;
    const res = await chat();
    assert.equal(res.status, status, fixture);
    assert.equal((await res.json()).code, code);
    assert.equal(generated.length, previousGenerations);
    assert.equal(saved.length, 0);
  }

  outcome = "clear";
  stages.length = 0;
  const res = await chat("When does the office open? \u{1F552}");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.sources, [{ id: "manual", title: "Manual" }]);
  assert.equal(body.answer, "The office opens at nine.");
  assert.deepEqual([...new Set(stages)], ["behavior", "input", "retrieval", "output"]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].email, "employee@example.invalid");
  assert.deepEqual(saved[0].vaultIds, ["manual"]);

  stages.length = 0;
  const multilingual = await chat("When does the office open? \u0985\u09AB\u09BF\u09B8");
  assert.equal(multilingual.status, 400);
  assert.equal((await multilingual.json()).code, "LANGUAGE_NOT_SUPPORTED");
  assert.deepEqual(stages, []);
  assert.equal(saved.length, 1);
});
