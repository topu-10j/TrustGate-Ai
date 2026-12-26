import { scanAndExtract } from "./vault-worker.js";
import { shouldWithholdDocument } from "./grounded-chat.js";

async function inspectDocument(orchestrator, scanInstructions, text, signal) {
  const characters = Array.from(text);
  const excerpts = [];
  let review = false;
  let diagnostic;
  // The extractor caps the text and the orchestrator bounds each window's runtime.
  for (let offset = 0; offset < characters.length; offset += 800) {
    signal?.throwIfAborted();
    const excerpt = characters.slice(offset, offset + 1000).join("");
    if (!excerpt.trim()) continue;
    if (scanInstructions) excerpts.push(excerpt);
    const result = await orchestrator.inspect("document", { text: excerpt }, { signal });
    diagnostic = {
      reason: result.reason,
      decision: result.decision,
      models: result.models?.map(model => ({
        modelId: model.modelId,
        status: model.status,
        mandatory: model.mandatory,
        disposition: model.disposition ?? null,
        riskScore: Number.isInteger(model.riskScore) ? model.riskScore : null,
        findingCount: Array.isArray(model.findings) ? model.findings.length : 0,
        findingTypes: Array.isArray(model.findings)
          ? model.findings.map(finding => typeof finding.type === "string" ? finding.type : "UNKNOWN").slice(0, 16)
          : []
      }))
    };
    if (result.decision === "BLOCK") return { decision: "BLOCK", diagnostic };
    if (result.decision === "REVIEW") review = true;
    if (result.reason === "MANDATORY_UNAVAILABLE") return { decision: "REVIEW", diagnostic };
  }
  if (review) return { decision: "REVIEW", diagnostic };
  for (const excerpt of excerpts) {
    signal?.throwIfAborted();
    if (shouldWithholdDocument(await scanInstructions(excerpt))) return { decision: "REVIEW", diagnostic };
  }
  return { decision: "ALLOW", diagnostic };
}

export async function processVaultQueue(knowledge, scan = scanAndExtract, { client, signal, stopSignal, orchestrator, scanInstructions } = {}) {
  const counts = { clean: 0, rejected: 0, unchanged: 0, deferred: 0 };
  if (stopSignal?.aborted) return counts;
  for (const file of await knowledge.pending(undefined, client)) {
    if (stopSignal?.aborted) break;
    signal?.throwIfAborted();
    let status;
    let stage = "scan";
    try {
      const result = await scan(file, { signal });
      signal?.throwIfAborted();
      let rejected = result.rejected;
      if (orchestrator && !rejected) {
        stage = "inspection";
        const inspection = await inspectDocument(orchestrator, scanInstructions, result.text, signal);
        if (inspection.decision === "REVIEW") {
          console.error("Vault inspection decision.", JSON.stringify(inspection.diagnostic));
          throw Object.assign(new Error("Document inspection requires review"), { code: "VAULT_INSPECTION_REVIEW" });
        }
        rejected = inspection.decision === "BLOCK";
      }
      signal?.throwIfAborted();
      stage = "indexing";
      status = await knowledge.finishScan(file, result.text, { ...result, rejected }, client);
    } catch (error) {
      // Never release a file on error. If the DB is unavailable, deferScan throws
      // and the cycle fails instead of reporting a retry that was not recorded.
      signal?.throwIfAborted();
      if (error?.code === "VAULT_ROLLBACK_FAILED") throw error;
      // Keep operational details useful while excluding messages, SQL, paths,
      // document text, credentials, and provider responses from the log.
      const code = typeof error?.code === "string" && /^[A-Z0-9_-]{1,48}$/i.test(error.code)
        ? error.code
        : "UNSPECIFIED";
      console.error("Vault document deferred.", { stage, code });
      status = await knowledge.deferScan(file, client) ? "deferred" : "unchanged";
    }
    counts[status]++;
  }
  return counts;
}
