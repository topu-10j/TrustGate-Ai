import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { createPostgresKnowledge } from "../src/postgres-knowledge.js";
import { processVaultQueue } from "../src/vault-queue.js";
import { scanAndExtract } from "../src/vault-worker.js";
import {
    runExclusiveVaultCycle,
    runVaultScheduler,
    vaultPollInterval
} from "../src/vault-scheduler.js";

function fixture({
    acquired = true,
    released = true,
    lockError = false
} = {}) {
    const calls = [];

    const client = Object.assign(new EventEmitter(), {
        async query(sql, args) {
            assert.deepEqual(args, [18473, 2]);

            if (sql.includes("pg_try_advisory_lock")) {
                calls.push("lock");

                if (lockError) {
                    throw new Error("Database unavailable");
                }

                return { rows: [{ acquired }] };
            }

            if (sql.includes("pg_advisory_unlock")) {
                calls.push("unlock");
                return { rows: [{ released }] };
            }

            throw new Error("Unexpected query");
        },

        release(discard) {
            calls.push(["release", discard]);
        }
    });

    return {
        calls,
        client,
        pool: {
            async connect() {
                return client;
            }
        }
    };
}

test("Vault cycle acquires and releases the shared lock", async () => {
    const { pool, calls } = fixture();

    const result = await runExclusiveVaultCycle(
        pool, {}, async () => {
            calls.push("scan");

            return {
                clean: 1,
                rejected: 0,
                unchanged: 0,
                deferred: 0
            };
        }
    );

    assert.equal(result.skipped, false);
    assert.equal(result.clean, 1);

    assert.deepEqual(calls, [
        "lock", "scan", "unlock",
        ["release", false]
    ]);
});

test("Vault cycle skips when another worker owns the lock", async () => {
    const { pool, calls } = fixture({
        acquired: false
    });

    const result = await runExclusiveVaultCycle(
        pool, {}, async () => {
            assert.fail("Concurrent scanning must not start");
        }
    );

    assert.deepEqual(result, { skipped: true });
    assert.deepEqual(calls, [
        "lock", ["release", false]
    ]);
});

test("Vault cycle releases lock after scan failure", async () => {
    const { pool, calls } = fixture();

    await assert.rejects(
        runExclusiveVaultCycle(pool, {}, async () => {
            throw new Error("Scanner failed");
        }),
        /Scanner failed/
    );

    assert.deepEqual(calls, [
        "lock", "unlock", ["release", false]
    ]);
});

test("Database lock failure prevents scanning", async () => {
    const { pool, calls } = fixture({
        lockError: true
    });

    await assert.rejects(
        runExclusiveVaultCycle(pool, {}, async () => {
            assert.fail("Unsafe scan attempted");
        }),
        /Database unavailable/
    );

    assert.deepEqual(calls, [
        "lock", ["release", true]
    ]);
});

test("Lost advisory lock discards database connection", async () => {
    const { pool, calls } = fixture({
        released: false
    });

    await assert.rejects(
        runExclusiveVaultCycle(pool, {}, async () => ({
            clean: 0
        })),
        /Vault worker lock lost/
    );

    assert.deepEqual(calls, [
        "lock", "unlock", ["release", true]
    ]);
});

test("Scheduler rejects invalid polling intervals", async () => {
    assert.equal(vaultPollInterval(), 15000);
    assert.equal(vaultPollInterval("1000"), 1000);
    assert.equal(vaultPollInterval("300000"), 300000);
    for (const intervalMs of [0, 999, 300001, NaN, 1500.5, "", "1e3", "1000ms", "1000.0"]) {
        await assert.rejects(
            runVaultScheduler({
                intervalMs,
                cycle: async () => {
                    assert.fail("Invalid scheduler started");
                }
            }),
            /Invalid Vault polling interval/
        );
    }
});

test("Scheduler retries failed cycles without overlapping", async () => {
    const controller = new AbortController();

    let cycles = 0;
    let active = 0;
    let errors = 0;
    let waits = 0;

    await runVaultScheduler({
        signal: controller.signal,
        intervalMs: 15000,

        async cycle() {
            assert.equal(active, 0);
            active++;
            cycles++;

            try {
                await Promise.resolve();

                if (cycles === 1) {
                    throw new Error("Temporary scanner failure");
                }

                controller.abort();
                return { clean: 1 };

            } finally {
                active--;
            }
        },

        onError(message) {
            assert.match(message, /Pending files remain protected/);
            errors++;
        },

        async wait(ms) {
            assert.equal(ms, 15000);
            assert.equal(active, 0);
            waits++;
        }
    });

    assert.equal(cycles, 2);
    assert.equal(errors, 1);
    assert.equal(waits, 1);
    assert.equal(active, 0);
});

test("Scheduler stops gracefully when aborted", async () => {
    const controller = new AbortController();

    let cycles = 0;

    await runVaultScheduler({
        signal: controller.signal,

        async cycle() {
            cycles++;
            return { clean: 0 };
        },

        async wait() {
            controller.abort();
        }
    });

    assert.equal(cycles, 1);
});

test("simultaneous workers contend for the same lock and the winner retains its session", async () => {
    let owner;
    const pool = {
        async connect() {
            const client = new EventEmitter();
            client.query = async (sql) => {
                if (sql.includes("pg_try_advisory_lock")) {
                    if (owner) return { rows: [{ acquired: false }] };
                    owner = client;
                    return { rows: [{ acquired: true }] };
                }
                assert.match(sql, /pg_advisory_unlock/);
                assert.equal(owner, client);
                owner = undefined;
                return { rows: [{ released: true }] };
            };
            client.release = (discard) => assert.equal(discard, false);
            return client;
        }
    };
    const entered = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const first = runExclusiveVaultCycle(pool, {}, async (_knowledge, _scan, { client }) => {
        entered.resolve();
        assert.equal(owner, client);
        await finish.promise;
        assert.equal(owner, client);
        return { clean: 1 };
    });
    await entered.promise;
    try {
        assert.deepEqual(await runExclusiveVaultCycle(pool, {}, async () => {
            assert.fail("Second worker started processing");
        }), { skipped: true });
    } finally {
        finish.resolve();
        assert.deepEqual(await first, { skipped: false, clean: 1 });
    }
});

test("a lost lock-owning session aborts the scan and prevents completion or a retry write", async () => {
    const { pool, client, calls } = fixture();
    await assert.rejects(runExclusiveVaultCycle(pool, {
        async pending(_limit, connection) {
            assert.equal(connection, client);
            return [{ id: "fixture" }];
        },
        async finishScan() { assert.fail("Disconnected worker attempted release"); },
        async deferScan() { assert.fail("Disconnected worker attempted a retry write"); }
    }, (store, _scan, options) => processVaultQueue(store, async (_file, { signal }) => {
        client.emit("error", new Error("synthetic connection loss"));
        assert.equal(signal.aborted, true);
        return { rejected: false, text: "synthetic approved excerpt" };
    }, options)), { name: "AbortError" });
    assert.deepEqual(calls, ["lock", ["release", true]]);
});

test("a failed indexing rollback discards the session without recording a retry", async () => {
    const { pool, client, calls } = fixture();
    const store = await createPostgresKnowledge({ async query() {} });
    const lockQuery = client.query;
    client.query = async (sql, args) => {
        if (sql.includes("pg_try_advisory_lock")) return lockQuery(sql, args);
        if (sql.includes("SELECT id, filename")) {
            return { rows: [{ id: "fixture", sha256: "digest" }] };
        }
        if (sql === "BEGIN" || sql.includes("SET scan_status")) return { rowCount: 1 };
        if (sql === "ROLLBACK" || sql.includes("INSERT INTO trustgate_vault_chunks")) {
            throw new Error("synthetic database failure");
        }
        assert.fail("An unsafe statement was issued after the failed rollback");
    };
    await assert.rejects(runExclusiveVaultCycle(pool, store, (knowledge, _scan, options) =>
        processVaultQueue(knowledge, async () => ({ rejected: false, text: "synthetic excerpt" }), options)),
    { code: "VAULT_ROLLBACK_FAILED" });
    assert.deepEqual(calls, ["lock", ["release", true]]);
});

test("watcher retries a database outage, indexes approved files, and defers scanner failures", async () => {
    const controller = new AbortController();
    const { pool, client, calls } = fixture();
    const files = ["scanner-failure", "approved", "rejected", "archived"].map(id => ({ id, sha256: "digest" }));
    const db = [];
    const errors = [];
    const embedded = [];
    const store = await createPostgresKnowledge({
        async query() { return { rowCount: 1 }; },
        async connect() { assert.fail("Indexing opened a second connection"); }
    }, { async embed(mode, chunks) {
        assert.equal(mode, "passage");
        embedded.push(...chunks);
        return chunks.map(() => Array(384).fill(0.1));
    } });
    const lockQuery = client.query;
    let unavailable = true;
    client.query = async (sql, args) => {
        if (sql.includes("advisory_lock") || sql.includes("advisory_unlock")) return lockQuery(sql, args);
        db.push({ sql, args });
        if (sql.includes("SELECT id, filename")) {
            if (unavailable) {
                unavailable = false;
                throw new Error("synthetic database error");
            }
            assert.match(sql, /scan_retry_at <= now\(\)/);
            assert.match(sql, /scan_status = 'pending_scan' AND archived_at IS NULL/);
            return { rows: files };
        }
        return { rowCount: args?.[0] === "archived" ? 0 : 1, rows: [{}] };
    };

    await runVaultScheduler({
        signal: controller.signal,
        cycle: () => runExclusiveVaultCycle(pool, store, (knowledge, _scan, options) =>
            processVaultQueue(knowledge, async ({ id }) => {
                if (id === "scanner-failure") throw new Error("synthetic scanner error");
                return { rejected: id === "rejected", text: `synthetic ${id} excerpt` };
            }, options)),
        async wait(ms) { assert.equal(ms, 15000); },
        onError(message) {
            errors.push(message);
            if (errors.length > 1) controller.abort();
        },
        onResult(result) {
            controller.abort();
            assert.deepEqual(result, { skipped: false, clean: 1, rejected: 1, unchanged: 1, deferred: 1 });
        }
    });

    assert.deepEqual(errors, ["Vault cycle failed. Pending files remain protected."]);
    assert.deepEqual(calls, ["lock", "unlock", ["release", false], "lock", "unlock", ["release", false]]);
    assert.match(db.find(({ args }) => args?.[0] === "scanner-failure").sql, /interval '1 minute'/);
    const indexed = db.filter(({ sql }) => sql.includes("INSERT INTO trustgate_vault_chunks"));
    assert.equal(indexed.length, 1);
    assert.match(indexed[0].sql, /body, embedding/);
    assert.equal(indexed[0].args[0], "approved");
    assert.deepEqual(embedded, ["synthetic approved excerpt", "synthetic archived excerpt"]);
    assert.match(db.find(({ args }) => args?.[0] === "archived").sql, /AND archived_at IS NULL/);
    assert.deepEqual(db.find(({ sql }) => sql.includes("INSERT INTO trustgate_incidents")).args,
        ["FILE_REJECTED", "high", null, "rejected"]);
});

test("watcher cancels its real polling timer when stopped while idle", async () => {
    const controller = new AbortController();
    let cycles = 0;
    await runVaultScheduler({
        signal: controller.signal,
        intervalMs: 300000,
        async cycle() { cycles++; },
        onResult() { setImmediate(() => controller.abort()); }
    });
    assert.equal(cycles, 1);
});

test("shutdown finishes the active document and releases the lock before starting another", async () => {
    const { pool, calls } = fixture();
    const controller = new AbortController();
    const entered = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const cycle = runExclusiveVaultCycle(pool, {
        async pending() { return [{ id: "active" }, { id: "next" }]; },
        async finishScan({ id }) { calls.push(id); return "clean"; }
    }, (store, _scan, options) => processVaultQueue(store, async ({ id }, { signal }) => {
        assert.equal(id, "active");
        entered.resolve();
        await finish.promise;
        assert.equal(signal.aborted, false);
        return { rejected: false, text: "synthetic excerpt" };
    }, options), controller.signal);
    await entered.promise;
    controller.abort();
    finish.resolve();
    assert.deepEqual(await cycle, { skipped: false, clean: 1, rejected: 0, unchanged: 0, deferred: 0 });
    assert.deepEqual(calls, ["lock", "active", "unlock", ["release", false]]);
});

test("ClamAV requires a clean verdict for the exact file before starting extraction", async () => {
    const file = { filename: "fixture.txt", mime_type: "text/plain", content: Buffer.from("synthetic text") };
    for (const reply of ["", "a-different-file: OK", undefined]) {
        let calls = 0;
        const work = scanAndExtract(file, {
            env: {},
            async execute(command, args) {
                calls++;
                if (command === "clamscan") {
                    assert.ok(args.includes("--alert-exceeds-max"));
                    return { stdout: reply ?? `${args.at(-1)}: OK\r\n` };
                }
                return { stdout: JSON.stringify({ text: "synthetic text" }) };
            }
        });
        if (reply === undefined) {
            assert.deepEqual(await work, { rejected: false, text: "synthetic text" });
            assert.equal(calls, 2);
        } else {
            await assert.rejects(work, /Nothing was released/);
            assert.equal(calls, 1);
        }
    }
});

test("ClamAV scan limits defer the document while a confirmed detection is rejected", async () => {
    const file = { filename: "fixture.txt", mime_type: "text/plain", content: Buffer.from("synthetic text") };
    for (const verdict of ["Heuristics.Limits.Exceeded", "Heuristics.Limits.Exceeded.MaxScanSize", "TrustGate.Test"]) {
        const work = scanAndExtract(file, {
            env: {},
            async execute(command, args) {
                assert.equal(command, "clamscan");
                throw Object.assign(new Error("synthetic verdict"), { code: 1, stdout: `${args.at(-1)}: ${verdict} FOUND\r\n` });
            }
        });
        if (verdict === "TrustGate.Test") {
            assert.deepEqual(await work, { rejected: true, text: "" });
        } else {
            await assert.rejects(work, { code: "VAULT_SCANNER_FAILURE" });
        }
    }
});

test("Python exit 2 only rejects a file when the extractor declares it unreadable", async () => {
    const file = { filename: "fixture.txt", mime_type: "text/plain", content: Buffer.from("synthetic text") };
    for (const stdout of ["", '{"error":"unreadable"}\r\n']) {
        const work = scanAndExtract(file, {
            env: {},
            async execute(command, args) {
                if (command === "clamscan") return { stdout: `${args.at(-1)}: OK` };
                throw Object.assign(new Error("synthetic extractor exit"), { code: 2, stdout });
            }
        });
        if (stdout) {
            assert.deepEqual(await work, { rejected: true, text: "" });
        } else {
            await assert.rejects(work, { code: "VAULT_EXTRACTION_FAILURE" });
        }
    }
});
