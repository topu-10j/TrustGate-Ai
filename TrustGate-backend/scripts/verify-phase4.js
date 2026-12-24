import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer as httpServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "../src/server.js";
import { createPostgresPool, provisionPostgresAccounts } from "../src/postgres-accounts.js";
import { makeLocalAccount } from "../src/local-accounts.js";
import { organizationBackend } from "../src/organization-backend.js";
import { modelEndpoint } from "../src/model-transport.js";
import { createIndicatorLookup } from "../src/security-connectors.js";
import { forwardSiemBatch } from "../src/postgres-siem.js";
import { createOrganizationDirectory } from "../src/postgres-organizations.js";

process.env.TRUSTGATE_MFA_KEY = randomBytes(32).toString("base64");
const database = process.env.PHASE4_DATABASE || "trustgate";
const pool = createPostgresPool("disposable", {
  PGHOST: "127.0.0.1", PGPORT: process.env.PHASE4_PG_PORT,
  PGUSER: "trustgate_verify", PGDATABASE: database, PGSSLMODE: "disable"
}, "public");
let backend, sink;
try {
  const guard = await pool.query("SELECT current_user AS actor, to_regclass('trustgate_accounts') IS NULL AS fresh");
  assert.deepEqual(guard.rows[0], { actor: "trustgate_verify", fresh: true });
  await createOrganizationDirectory(pool);
  const records = await Promise.all(["admin", "employee"].map(role =>
    makeLocalAccount(role + "@example.invalid", role, "synthetic-application-password")));
  await provisionPostgresAccounts(pool, records);
  await organizationBackend(pool, { organization: "default", integrated: true, migrate: true });
  const state = await organizationBackend(pool, { organization: "default", integrated: true });
  const lookup = createIndicatorLookup(modelEndpoint({
    url: process.env.PHASE4_INTEL_URL, apiKey: process.env.PHASE4_INTEL_KEY
  }, true));
  backend = createServer({ ...state, indicatorLookup: lookup });
  backend.listen(0, "127.0.0.1");
  await once(backend, "listening");
  const base = "http://127.0.0.1:" + backend.address().port;
  const post = (path, data, cookie) => fetch(base + path, { method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(data) });
  const login = async role => {
    const result = await post("/api/auth/login", { email: role + "@example.invalid", password: "synthetic-application-password" });
    assert.equal(result.status, 200);
    return result.headers.get("set-cookie").split(";")[0];
  };
  const admin = await login("admin"), employee = await login("employee");
  assert.equal((await post("/api/security/indicators/check", { value: "phase4.example.invalid" }, employee)).status, 403);
  const response = await post("/api/security/indicators/check", { value: "phase4.example.invalid" }, admin);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { matched: true, indicatorType: "domain", confidence: .9 });
  let queued = await pool.query("SELECT * FROM trustgate_siem_outbox");
  assert.equal(queued.rows.length, 1);
  assert.equal(queued.rows[0].event_type, "THREAT_INDICATOR_MATCH");
  console.log("PASS actual intelligence HTTP lookup, authorized incident, atomic outbox");

  await pool.query("CREATE SCHEMA trustgate_org_other");
  const other = createPostgresPool("disposable", {
    PGHOST: "127.0.0.1", PGPORT: process.env.PHASE4_PG_PORT,
    PGUSER: "trustgate_verify", PGDATABASE: database, PGSSLMODE: "disable"
  }, "trustgate_org_other");
  try {
    await provisionPostgresAccounts(other, records);
    await organizationBackend(other, { organization: "other", integrated: true, migrate: true });
    assert.equal((await other.query("SELECT count(*)::int AS n FROM trustgate_siem_outbox")).rows[0].n, 0);
    console.log("PASS tenant outbox isolation");
  } finally { await other.end(); }
  const received = [];
  let fail = true;
  sink = httpServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    received.push(JSON.parse(raw));
    res.writeHead(fail ? 503 : 204).end();
  });
  sink.listen(0, "127.0.0.1");
  await once(sink, "listening");
  const target = modelEndpoint({ url: "http://127.0.0.1:" + sink.address().port + "/events",
    apiKey: "synthetic-sink-credential".padEnd(32, "x") }, true);
  assert.deepEqual(await forwardSiemBatch(pool, "default", target), { delivered: 0, deferred: 1 });
  queued = await pool.query("SELECT attempts, delivered_at FROM trustgate_siem_outbox");
  assert.equal(queued.rows[0].attempts, 1);
  assert.equal(queued.rows[0].delivered_at, null);
  console.log("PASS durable retry after collector failure");
  await pool.query("UPDATE trustgate_siem_outbox SET next_attempt_at = now()");
  fail = false;
  const batches = await Promise.all([forwardSiemBatch(pool, "default", target), forwardSiemBatch(pool, "default", target)]);
  assert.equal(batches.reduce((sum, batch) => sum + batch.delivered, 0), 1);
  assert.equal(received.length, 2);
  assert.equal(received[0].eventId, received[1].eventId);
  assert.equal(received[1].tenant, createHash("sha256").update("default").digest("hex"));
  assert.equal(JSON.stringify(received).includes("phase4.example.invalid"), false);
  console.log("PASS recovery, concurrent claims, stable event ID and redaction");
  await pool.query("BEGIN");
  await pool.query("INSERT INTO trustgate_incidents(type,severity) VALUES('PROMPT_BLOCKED','high')");
  await pool.query("ROLLBACK");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM trustgate_siem_outbox")).rows[0].n, 1);
  console.log("PASS incident rollback leaves no orphan event");
  await pool.query("UPDATE trustgate_siem_outbox SET attempts = 4, delivered_at = NULL, next_attempt_at = now()");
  fail = true;
  assert.deepEqual(await forwardSiemBatch(pool, "default", target), { delivered: 0, deferred: 1 });
  await pool.query("UPDATE trustgate_siem_outbox SET next_attempt_at = now()");
  assert.deepEqual(await forwardSiemBatch(pool, "default", target), { delivered: 0, deferred: 0 });
  assert.equal((await pool.query("SELECT attempts FROM trustgate_siem_outbox")).rows[0].attempts, 5);
  console.log("PASS exhausted retries retained for operator recovery");
} finally {
  for (const server of [backend, sink].filter(Boolean)) { server.closeAllConnections(); await new Promise(r => server.close(r)); }
  await pool.end();
}
