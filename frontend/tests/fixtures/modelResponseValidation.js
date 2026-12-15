const RESPONSE_KEYS = new Set([
  "schema_version",
  "request_id",
  "model_id",
  "model_version",
  "risk_score",
  "findings",
  "latency_ms",
]);

const FINDING_KEYS = new Set(["threat_type", "confidence", "start", "end"]);
const MODEL_THREATS = Object.freeze({
  injection_jailbreak: new Set(["PROMPT_INJECTION", "JAILBREAK"]),
  phishing: new Set(["PHISHING"]),
  behavioral: new Set(["BEHAVIORAL_ANOMALY"]),
  dlp: new Set(["SENSITIVE_DATA"]),
  document_rag: new Set(["DOCUMENT_INJECTION", "RAG_POISONING"]),
});

/**
 * Validate untrusted model-service JSON against the shared response contract.
 * This is a browser-side safety gate, not a replacement for backend validation.
 */
export function validateModelResponse(response, request) {
  const invalid = () => {
    throw new Error("Model response failed the shared contract validation.");
  };

  if (!response || typeof response !== "object" || Array.isArray(response)) invalid();
  if (Object.keys(response).some((key) => !RESPONSE_KEYS.has(key))) invalid();
  if (response.schema_version !== "1.0") invalid();
  if (typeof response.request_id !== "string" || !response.request_id || response.request_id.length > 128) invalid();
  if (!request || response.request_id !== request.request_id) invalid();
  if (!Object.hasOwn(MODEL_THREATS, response.model_id) || response.model_id !== request.model_id) invalid();
  if (typeof response.model_version !== "string" || !response.model_version || response.model_version.length > 64) invalid();
  if (!Number.isInteger(response.risk_score) || response.risk_score < 0 || response.risk_score > 100) invalid();
  if (typeof response.latency_ms !== "number" || !Number.isFinite(response.latency_ms) || response.latency_ms < 0) invalid();
  if (!Array.isArray(response.findings) || response.findings.length > 128) invalid();

  const allowedThreats = MODEL_THREATS[response.model_id];
  for (const finding of response.findings) {
    if (!finding || typeof finding !== "object" || Array.isArray(finding)) invalid();
    if (Object.keys(finding).some((key) => !FINDING_KEYS.has(key))) invalid();
    if (!allowedThreats.has(finding.threat_type)) invalid();
    if (typeof finding.confidence !== "number" || !Number.isFinite(finding.confidence) || finding.confidence < 0 || finding.confidence > 1) invalid();

    const hasStart = Object.hasOwn(finding, "start");
    const hasEnd = Object.hasOwn(finding, "end");
    if (hasStart !== hasEnd) invalid();
    if (hasStart) {
      if (response.model_id === "behavioral") invalid();
      if (!Number.isInteger(finding.start) || !Number.isInteger(finding.end) || finding.start < 0 || finding.end <= finding.start) invalid();
      const inputText = request.input?.text;
      if (typeof inputText === "string" && finding.end > inputText.length) invalid();
    }
  }

  return response;
}
