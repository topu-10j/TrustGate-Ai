import { scanAndExtract } from "./vault-worker.js";
import { hasDocumentInstructionSignal } from "./grounded-chat.js";

async function inspectDocument(orchestrator, scanInstructions, text, signal) {
  const characters = Array.from(text);
  const excerpts = [];
  let review = false;
  // The extractor caps the text and the orchestrator bounds each window's runtime.
  for (let offset = 0; offset < characters.length; offset += 800) {
    signal?.throwIfAborted();
    const excerpt = characters.slice(offset, offset + 1000).join("");
    if (!excerpt.trim()) continue;
    if (scanInstructions) excerpts.push(excerpt);
    const result = await orchestrator.inspect("document", { text: excerpt }, { signal });
    if (result.decision === "BLOCK") return "BLOCK";
    if (result.decision === "REVIEW") review = true;
    if (result.reason === "MANDATORY_UNAVAILABLE") return "REVIEW";
  }
  if (review) return "REVIEW";
  for (const excerpt of excerpts) {
    signal?.throwIfAborted();
    if (hasDocumentInstructionSignal(await scanInstructions(excerpt))) return "REVIEW";
  }
  return "ALLOW";
}

export async function processVaultQueue(knowledge, scan = scanAndExtract, { client, signal, stopSignal, orchestrator, scanInstructions } = {}) {
  const counts = { clean: 0, rejected: 0, unchanged: 0, deferred: 0 };
  if (stopSignal?.aborted) return counts;
  for (const file of await knowledge.pending(undefined, client)) {
    if (stopSignal?.aborted) break;
    signal?.throwIfAborted();
    let status;
    try {
      const result = await scan(file, { signal });
      signal?.throwIfAborted();
      let rejected = result.rejected;
      if (orchestrator && !rejected) {
        const decision = await inspectDocument(orchestrator, scanInstructions, result.text, signal);
        if (decision === "REVIEW") throw new Error("Document inspection requires review");
        rejected = decision === "BLOCK";
      }
      signal?.throwIfAborted();
      status = await knowledge.finishScan(file, result.text, { ...result, rejected }, client);
    } catch (error) {
      // Never release a file on error. If the DB is unavailable, deferScan throws
      // and the cycle fails instead of reporting a retry that was not recorded.
      signal?.throwIfAborted();
      if (error?.code === "VAULT_ROLLBACK_FAILED") throw error;
      status = await knowledge.deferScan(file, client) ? "deferred" : "unchanged";
    }
    counts[status]++;
  }
  return counts;
}
