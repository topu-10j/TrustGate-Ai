import { scanAndExtract } from "./vault-worker.js";

export async function processVaultQueue(knowledge, scan = scanAndExtract, { client, signal, stopSignal } = {}) {
  const counts = { clean: 0, rejected: 0, unchanged: 0, deferred: 0 };
  if (stopSignal?.aborted) return counts;
  for (const file of await knowledge.pending(undefined, client)) {
    if (stopSignal?.aborted) break;
    signal?.throwIfAborted();
    let status;
    try {
      const result = await scan(file, { signal });
      signal?.throwIfAborted();
      status = await knowledge.finishScan(file, result.text, result, client);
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
