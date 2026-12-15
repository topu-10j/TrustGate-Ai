import { setTimeout as sleep } from "node:timers/promises";
import { processVaultQueue } from "./vault-queue.js";

const LOCK_NAMESPACE = 18473;
const LOCK_ID = 2;

export function vaultPollInterval(value = 15000) {
    const intervalMs = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
    if (!Number.isInteger(intervalMs) || intervalMs < 1000 || intervalMs > 300000) {
        throw new Error("Invalid Vault polling interval. Set TRUSTGATE_VAULT_POLL_MS to an integer from 1000 to 300000.");
    }
    return intervalMs;
}

export async function runExclusiveVaultCycle(
    pool,
    knowledge,
    processQueue = processVaultQueue,
    stopSignal
) {
    const client = await pool.connect();

    let acquired = false;
    let discard = false;
    const connection = new AbortController();
    const onConnectionError = () => {
        discard = true;
        connection.abort();
    };
    client.on("error", onConnectionError);

    try {
        let result;

        try {
            result = await client.query(
                "SELECT pg_try_advisory_lock($1, $2) AS acquired",
                [LOCK_NAMESPACE, LOCK_ID]
            );
        } catch (error) {
            discard = true;
            throw error;
        }

        acquired = result.rows[0]?.acquired === true;

        if (!acquired) {
            return { skipped: true };
        }

        // Use the lock-owning session for all queue queries and transactions.
        connection.signal.throwIfAborted();
        const counts = await processQueue(knowledge, undefined, { client, signal: connection.signal, stopSignal });
        connection.signal.throwIfAborted();

        return {
            skipped: false,
            ...counts
        };

    } catch (error) {
        if (error?.code === "VAULT_ROLLBACK_FAILED") discard = true;
        throw error;
    } finally {
        try {
            if (acquired && !discard) {
                const result = await client.query(
                    "SELECT pg_advisory_unlock($1, $2) AS released",
                    [LOCK_NAMESPACE, LOCK_ID]
                );

                if (result.rows[0]?.released !== true) {
                    discard = true;
                    throw new Error("Vault worker lock lost.");
                }
            }
        } catch (error) {
            discard = true;
            throw error;
        } finally {
            client.removeListener("error", onConnectionError);
            client.release(discard);
        }
    }
}

export async function runVaultScheduler({
    cycle,
    signal,
    intervalMs,
    onResult = () => {},
    onError = () => {},
    wait = sleep
}) {
    intervalMs = vaultPollInterval(intervalMs);

    while (!signal?.aborted) {
        try {
            const result = await cycle();
            onResult(result);
        } catch (error) {
            onError(error?.code === "VECTOR_NOT_AVAILABLE"
                ? "Enable pgvector in the TrustGate database for vector indexing."
                : "Vault cycle failed. Pending files remain protected.");
        }

        if (signal?.aborted) break;

        try {
            await wait(intervalMs, undefined, { signal });
        } catch (error) {
            if (signal?.aborted) break;
            throw error;
        }
    }
}
