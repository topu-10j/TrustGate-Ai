const DECISIONS = new Set(["ALLOW", "WARN", "REVIEW", "BLOCK"]);
const STAGES = new Set(["input", "retrieval", "output", "behavior", "document"]);
const REASONS = new Set([
  "NO_SIGNAL",
  "ADVISORY_SIGNAL",
  "MANDATORY_UNAVAILABLE",
  "MANDATORY_REVIEW",
  "DOCUMENT_THREAT",
  "DLP_MASKED",
]);
const MODEL_IDS = new Set([
  "injection_jailbreak",
  "phishing",
  "behavioral",
  "dlp",
  "document_rag",
]);
const FINDING_TYPES = new Set([
  "PROMPT_INJECTION",
  "JAILBREAK",
  "PHISHING",
  "SENSITIVE_DATA",
  "DOCUMENT_INJECTION",
  "RAG_POISONING",
  "BEHAVIORAL_ANOMALY",
]);
const DISPOSITIONS = new Set(["allow", "warn", "review", "block", "attack", "benign"]);
const hasOnlyKeys = (value, allowed) => Object.keys(value).every((key) => allowed.has(key));

// Mandatory services expected for each stage by the shared model orchestrator.
const REQUIRED_MODELS_BY_STAGE = Object.freeze({
  input: ["dlp"],
  retrieval: ["dlp", "document_rag"],
  output: ["dlp"],
  behavior: [],
  document: ["dlp", "document_rag"],
});

export function isCombinedRiskValid(security) {
  if (!security || typeof security !== "object" || Array.isArray(security)) return false;
  if (!hasOnlyKeys(security, new Set(["schemaVersion", "decision", "stages"]))) return false;
  if (security.schemaVersion !== "1.0" || !DECISIONS.has(security.decision)) return false;
  if (!Array.isArray(security.stages) || security.stages.length === 0) return false;

  return security.stages.every((stage) => {
    if (!stage || typeof stage !== "object" || Array.isArray(stage)) return false;
    if (!hasOnlyKeys(stage, new Set(["stage", "decision", "reason", "models"]))) return false;
    if (!STAGES.has(stage.stage) || !DECISIONS.has(stage.decision) || !REASONS.has(stage.reason)) return false;
    if (!Array.isArray(stage.models)) return false;

    const seen = new Set();
    return stage.models.every((model) => {
      if (!model || typeof model !== "object" || Array.isArray(model)) return false;
      const allowedModelKeys = new Set(["modelId", "mandatory", "status", "modelVersion", "riskScore", "latencyMs", "disposition", "findings"]);
      if (!hasOnlyKeys(model, allowedModelKeys)) return false;
      if (!MODEL_IDS.has(model.modelId) || typeof model.mandatory !== "boolean") return false;
      if (!["ok", "unavailable"].includes(model.status) || seen.has(model.modelId)) return false;
      if (Object.hasOwn(model, "modelVersion") && (typeof model.modelVersion !== "string" || model.modelVersion.length > 64)) return false;
      if (Object.hasOwn(model, "riskScore") && (!Number.isInteger(model.riskScore) || model.riskScore < 0 || model.riskScore > 100)) return false;
      if (Object.hasOwn(model, "latencyMs") && (!Number.isFinite(model.latencyMs) || model.latencyMs < 0)) return false;
      if (Object.hasOwn(model, "disposition") && model.disposition !== null && !DISPOSITIONS.has(model.disposition)) return false;
      if (Object.hasOwn(model, "findings")) {
        if (!Array.isArray(model.findings) || model.findings.length > 128) return false;
        if (!model.findings.every((finding) => finding && typeof finding === "object" && !Array.isArray(finding) &&
          hasOnlyKeys(finding, new Set(["type", "confidence"])) && FINDING_TYPES.has(finding.type) &&
          Number.isFinite(finding.confidence) && finding.confidence >= 0 && finding.confidence <= 1)) return false;
      }
      seen.add(model.modelId);
      return true;
    });
  });
}

export function hasUnavailableMandatoryModel(security) {
  if (!isCombinedRiskValid(security)) return false;

  return security.stages.some((stage) => {
    const byId = new Map(stage.models.map((model) => [model.modelId, model]));
    const missingRequired = REQUIRED_MODELS_BY_STAGE[stage.stage].some((modelId) => {
      const model = byId.get(modelId);
      return !model || model.mandatory !== true || model.status !== "ok";
    });
    const unavailableMandatory = stage.models.some(
      (model) => model.mandatory === true && model.status !== "ok",
    );
    return missingRequired || unavailableMandatory;
  });
}

export function combinedRiskDisplayDecision(security) {
  if (!isCombinedRiskValid(security)) return "UNKNOWN";
  return hasUnavailableMandatoryModel(security)
    ? "MANDATORY INSPECTION UNAVAILABLE"
    : security.decision;
}
