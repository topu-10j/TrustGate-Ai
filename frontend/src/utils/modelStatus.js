export const MODEL_IDS = Object.freeze([
  "injection_jailbreak",
  "phishing",
  "behavioral",
  "dlp",
  "document_rag",
]);

export const MODEL_LABELS = Object.freeze({
  injection_jailbreak: "Prompt Injection & Jailbreak",
  phishing: "Phishing Detection",
  behavioral: "Behavioral Threat Detection",
  dlp: "Sensitive Data Protection",
  document_rag: "Document & RAG Security",
});

const REQUIRED_MODEL_IDS = new Set(["dlp", "document_rag"]);

/**
 * Merge backend configuration and live health without promoting unknown states
 * to READY. A model is READY only when it is configured and the health probe
 * explicitly reports `ready`.
 */
export function buildFiveModelStatuses(configuration, health) {
  const indexRecords = (records) => {
    const byId = new Map();
    const duplicates = new Set();
    for (const item of Array.isArray(records) ? records : []) {
      if (!item || !MODEL_IDS.includes(item.modelId)) continue;
      if (byId.has(item.modelId)) {
        byId.delete(item.modelId);
        duplicates.add(item.modelId);
      } else if (!duplicates.has(item.modelId)) {
        byId.set(item.modelId, item);
      }
    }
    return { byId, duplicates };
  };
  const { byId: configById, duplicates: duplicateConfigIds } = indexRecords(configuration);
  const { byId: healthById, duplicates: duplicateHealthIds } = indexRecords(health?.models);

  return MODEL_IDS.map((model_id) => {
    const configuredModel = configById.get(model_id);
    const probe = healthById.get(model_id);
    const configured = configuredModel?.configured === true;
    const conflictingRecords = duplicateConfigIds.has(model_id) || duplicateHealthIds.has(model_id);
    const status = conflictingRecords
      ? "unavailable"
      : !configured
        ? "unconfigured"
        : probe?.status === "ready"
          ? "ready"
          : "unavailable";

    return {
      model_id,
      label: MODEL_LABELS[model_id],
      mandatory: REQUIRED_MODEL_IDS.has(model_id) || configuredModel?.mandatory === true || probe?.mandatory === true,
      configured,
      status,
      model_version: status === "ready" && typeof probe?.modelVersion === "string" ? probe.modelVersion : null,
      latency_ms: status === "ready" && Number.isFinite(probe?.latencyMs) ? probe.latencyMs : null,
    };
  });
}
