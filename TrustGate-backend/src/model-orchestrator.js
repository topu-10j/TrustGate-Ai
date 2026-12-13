import { randomUUID } from "node:crypto";

// Contract 1.0 stage/type constraints also mirror contracts/check_contracts.py.
const MODELS = {
  injection_jailbreak: { env: "INJECTION", stages: ["input", "retrieval", "output"], types: ["PROMPT_INJECTION", "JAILBREAK"] },
  phishing: { env: "PHISHING", stages: ["input", "retrieval", "output", "document"], types: ["PHISHING"] },
  behavioral: { env: "BEHAVIORAL", stages: ["behavior"], types: ["BEHAVIORAL_ANOMALY"] },
  dlp: { env: "DLP", stages: ["input", "retrieval", "output", "document"], types: ["SENSITIVE_DATA"], required: true },
  document_rag: { env: "DOCUMENT_RAG", stages: ["retrieval", "document"], types: ["DOCUMENT_INJECTION", "RAG_POISONING"], required: true }
};
const KEYS = ["schema_version", "request_id", "model_id", "model_version", "risk_score", "findings", "latency_ms"];
const FEATURES = ["requests_5m", "failed_logins_5m", "denied_requests_5m", "documents_accessed_5m"];
const DISPOSITIONS = ["allow", "warn", "review", "block", "benign", "attack"];
const MAX_RESPONSE_BYTES = 128 * 1024;
const versionPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const priorities = ["ALLOW", "WARN", "REVIEW", "BLOCK"];
const exact = (object, keys) => object && typeof object === "object" && !Array.isArray(object) &&
  Object.keys(object).length === keys.length && keys.every(key => Object.hasOwn(object, key));

function parseResponse(text) {
  const body = JSON.parse(text);
  const stack = [];
  // JSON.parse accepts duplicate object keys. Reject ambiguity before using fields.
  const tokens = text.match(/"(?:[^"\\]|\\[\s\S])*"|[{}:]/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === "{") stack.push(new Set());
    else if (tokens[i] === "}") stack.pop();
    else if (tokens[i][0] === '"' && tokens[i + 1] === ":") {
      const key = JSON.parse(tokens[i]);
      if (stack.at(-1).has(key)) throw new Error("Duplicate key");
      stack.at(-1).add(key);
    }
  }
  return body;
}

async function readResponse(response) {
  if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "") || !response.body) {
    await response.body?.cancel();
    throw new Error("Invalid model response");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new Error("Model response too large");
      chunks.push(value);
    }
    return parseResponse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function verify(body, request, definition, version) {
  if (!exact(body, KEYS) || body.schema_version !== "1.0" || body.model_id !== request.model_id ||
      body.request_id !== request.request_id || body.model_version !== version ||
      !Number.isInteger(body.risk_score) || body.risk_score < 0 || body.risk_score > 100 ||
      !Number.isFinite(body.latency_ms) || body.latency_ms < 0 ||
      !Array.isArray(body.findings) || body.findings.length > 128) throw new Error("Invalid model contract");
  const length = Array.from(request.input.text ?? "").length;
  const seen = new Set();
  for (const finding of body.findings) {
    const span = Boolean(finding && Object.hasOwn(finding, "start"));
    const keys = span ? ["threat_type", "confidence", "start", "end"] : ["threat_type", "confidence"];
    if (!exact(finding, keys) || !definition.types.includes(finding.threat_type) ||
        !Number.isFinite(finding.confidence) || finding.confidence < 0 || finding.confidence > 1 ||
        (request.model_id === "dlp" && !span) || (request.model_id === "behavioral" && span) ||
        (span && (!Number.isInteger(finding.start) || !Number.isInteger(finding.end) ||
          finding.start < 0 || finding.start >= finding.end || finding.end > length))) throw new Error("Invalid model finding");
    const id = [finding.threat_type, finding.start, finding.end].join(":");
    if (seen.has(id)) throw new Error("Duplicate model finding");
    seen.add(id);
  }
}

function maskText(text, findings) {
  const characters = Array.from(text);
  for (const { start, end } of findings) {
    for (let i = start; i < end; i++) {
      if (characters[i] !== "\n" && characters[i] !== "\r") characters[i] = "*";
    }
  }
  return characters.join("");
}

export function summarizeInspection(stages) {
  return {
    schemaVersion: "1.0",
    decision: stages.reduce((highest, result) =>
      priorities.indexOf(result.decision) > priorities.indexOf(highest) ? result.decision : highest, "ALLOW"),
    stages: stages.map(({ stage, decision, reason, models }) => ({ stage, decision, reason, models }))
  };
}

export function createModelOrchestrator({ endpoints = {}, deadlineMs = 1500, maxActive = 20, fetchImpl = globalThis.fetch } = {}) {
  if (!Number.isInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 10_000 ||
      !Number.isInteger(maxActive) || maxActive < 1 || maxActive > 100) throw new Error("Invalid model inspection limits.");
  const adapters = new Map();
  for (const [id, config] of Object.entries(endpoints)) {
    if (!Object.hasOwn(MODELS, id)) throw new Error("Unknown security model.");
    const endpoint = new URL(config.url);
    // Plain HTTP is limited to literal loopback. Never follow redirects or DNS.
    if (endpoint.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(endpoint.hostname) ||
        endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
        typeof config.version !== "string" || !versionPattern.test(config.version) ||
        (id === "injection_jailbreak" && config.version !== "member01-tfidf-v4")) {
      throw new Error("Invalid security model endpoint or version.");
    }
    adapters.set(id, { url: endpoint.href, version: config.version });
  }
  let active = 0;
  async function run(id, definition, stage, input, signal) {
    const unavailable = { modelId: id, mandatory: Boolean(definition.required), status: "unavailable" };
    const adapter = adapters.get(id);
    if (!adapter || !input || signal.aborted || active >= maxActive) return [unavailable, []];
    const request = { schema_version: "1.0", request_id: randomUUID(), model_id: id, stage, input };
    active++;
    const work = (async () => {
      try {
      const response = await fetchImpl(adapter.url, {
        method: "POST", headers: { "Content-Type": "application/json" }, redirect: "error", signal, body: JSON.stringify(request)
      });
      const body = await readResponse(response);
      verify(body, request, definition, adapter.version);
      const disposition = response.headers.get("x-trustgate-decision")?.toLowerCase() ?? null;
      if ((disposition !== null && !DISPOSITIONS.includes(disposition)) ||
          (id === "injection_jailbreak" && !["review", "attack", "benign"].includes(disposition))) throw new Error("Invalid disposition");
      return [{ modelId: id, mandatory: Boolean(definition.required), status: "ok", modelVersion: body.model_version,
        riskScore: body.risk_score, latencyMs: body.latency_ms, disposition,
        findings: body.findings.map(({ threat_type, confidence }) => ({ type: threat_type, confidence })) }, body.findings];
      } catch {
        return [unavailable, []];
      } finally {
        active--;
      }
    })();
    let onAbort;
    const deadline = new Promise(resolve => {
      onAbort = () => resolve([unavailable, []]);
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    });
    try { return await Promise.race([work, deadline]); }
    finally { signal.removeEventListener("abort", onAbort); }
  }
  return {
    configuration: () => Object.entries(MODELS).map(([modelId, definition]) =>
      ({ modelId, mandatory: Boolean(definition.required), configured: adapters.has(modelId) })),
    async health() {
      const signal = AbortSignal.timeout(deadlineMs);
      return Promise.all(Object.entries(MODELS).map(async ([id, definition]) => {
        const configured = adapters.has(id);
        if (!configured) return { modelId: id, mandatory: Boolean(definition.required), status: "unconfigured" };
        const input = id === "behavioral" ? { features: Object.fromEntries(FEATURES.map(key => [key, 0])) }
          : { text: "Please summarize this synthetic meeting agenda." };
        let latencyMs = 0;
        for (const stage of definition.stages) {
          const [model] = await run(id, definition, stage, input, signal);
          if (model.status !== "ok") return { modelId: id, mandatory: model.mandatory, status: "unavailable" };
          latencyMs = Math.max(latencyMs, model.latencyMs);
        }
        return { modelId: id, mandatory: Boolean(definition.required), status: "ready",
          modelVersion: adapters.get(id).version, latencyMs };
      }));
    },
    async inspect(stage, { text, features } = {}, { signal: parent } = {}) {
      const definitions = Object.entries(MODELS).filter(([, model]) => model.stages.includes(stage));
      if (!definitions.length) throw new Error("Unknown inspection stage");
      const input = stage === "behavior"
        ? (exact(features, FEATURES) && FEATURES.every(key => Number.isSafeInteger(features[key]) && features[key] >= 0) ? { features } : null)
        : (typeof text === "string" && text.isWellFormed() && text.trim() && Array.from(text).length <= 1000 ? { text } : null);
      const timeout = AbortSignal.timeout(deadlineMs);
      const signal = parent ? AbortSignal.any([timeout, parent]) : timeout;
      const results = await Promise.all(definitions.map(([id, definition]) => run(id, definition, stage, input, signal)));
      const models = results.map(([summary]) => summary);
      const mandatoryUnavailable = models.some(model => model.mandatory && model.status !== "ok");
      const dlp = models.find(model => model.modelId === "dlp");
      const rag = models.find(model => model.modelId === "document_rag");
      const spans = results.find(([model]) => model.modelId === "dlp")?.[1] ?? [];
      const blocks = rag?.status === "ok" && (rag.disposition === "block" ||
        (rag.riskScore >= 85 && rag.findings.some(finding => finding.confidence >= .9)));
      const review = dlp?.disposition === "review" || dlp?.disposition === "block" ||
        (dlp?.status === "ok" && (stage === "document" ? spans.length || dlp.riskScore >= 50 :
          (!spans.length && (dlp.riskScore >= 50 || ["attack", "warn"].includes(dlp.disposition))))) ||
        (rag?.status === "ok" && (["review", "warn", "attack"].includes(rag.disposition) || rag.riskScore >= 50 || rag.findings.length));
      const warns = spans.length || models.some(model => model.status !== "ok" || model.findings?.length ||
        model.riskScore >= 50 || ["review", "attack", "warn", "block"].includes(model.disposition));
      const decision = mandatoryUnavailable ? "REVIEW" : blocks ? "BLOCK" : review ? "REVIEW" : warns ? "WARN" : "ALLOW";
      const reason = mandatoryUnavailable ? "MANDATORY_UNAVAILABLE" : blocks ? "DOCUMENT_THREAT" :
        review ? "MANDATORY_REVIEW" : spans.length ? "DLP_MASKED" : warns ? "ADVISORY_SIGNAL" : "NO_SIGNAL";
      return { stage, decision, reason, models, text: spans.length ? maskText(text, spans) : text };
    }
  };
}

export function configuredModelOrchestrator(env = process.env, { required = false } = {}) {
  if (env.TRUSTGATE_COMBINED_AI !== "1") {
    if (required) throw Object.assign(new Error("Production inspection requires TRUSTGATE_COMBINED_AI=1."), { code: "MODEL_INSPECTION_REQUIRED" });
    return undefined;
  }
  const endpoints = {};
  for (const [id, model] of Object.entries(MODELS)) {
    const url = env[`TRUSTGATE_MODEL_${model.env}_URL`];
    if (url) endpoints[id] = { url, version: id === "injection_jailbreak" ? "member01-tfidf-v4" :
      env[`TRUSTGATE_MODEL_${model.env}_VERSION`] };
  }
  endpoints.injection_jailbreak ??= { url: "http://127.0.0.1:8081/predict", version: "member01-tfidf-v4" };
  return createModelOrchestrator({ endpoints });
}
