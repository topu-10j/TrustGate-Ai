import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "../src/server.js";
import { listenForFetch } from "../test-support/http-server.js";
import { connector, createIndicatorLookup, validIndicator } from "../src/security-connectors.js";
import { modelEndpoint } from "../src/model-transport.js";
import { forwardSiemBatch } from "../src/postgres-siem.js";

const endpoint = modelEndpoint({ url: "http://127.0.0.1:9999/check", apiKey: "synthetic-credential".padEnd(32, "x") }, true);

test("indicator validation treats URLs as data and rejects invalid inputs", () => {
  for (const value of ["sample.example.invalid", "192.0.2.8", "https://example.invalid/private?q=synthetic"]) assert.equal(validIndicator(value), true);
  for (const value of ["file:///tmp/a", "http://user:password@example.invalid", "999.1.2.3", "x\n.invalid"]) assert.equal(validIndicator(value), false);
  assert.equal(connector({}, "TEST"), undefined);
  assert.throws(() => connector({ TEST_URL: "https://example.invalid/check" }, "TEST"));
  assert.throws(() => connector({ TEST_URL: "http://169.254.169.254/check", TEST_API_KEY_FILE: "key" }, "TEST"));
});

test("intelligence response omits raw indicators and fails on oversized replies", async () => {
  const lookup = createIndicatorLookup(endpoint, { fetchImpl: async () => Response.json({
    matched: true, indicator_type: "domain", matched_indicator: "sensitive.example.invalid",
    source: "synthetic", confidence: .9
  }) });
  assert.deepEqual(await lookup("synthetic.example.invalid"), { matched: true, indicatorType: "domain", confidence: .9 });
  const oversized = createIndicatorLookup(endpoint, { fetchImpl: async () => Response.json({ text: "x".repeat(20000) }) });
  await assert.rejects(oversized("synthetic.example.invalid"));
});

test("lookup route enforces authorization and stores only incident metadata", async t => {
  const incidents = [], audit = [];
  let lookups = 0;
  let unavailable = false;
  const base = await listenForFetch(t, createServer({
    accountSource: "postgres", organization: "fixture",
    authenticate: async email => ({ email, role: email.startsWith("admin") ? "admin" : "employee" }),
    knowledge: { recordIncident: async event => incidents.push(event) },
    audit: { record: async event => audit.push(event) },
    indicatorLookup: async () => {
      lookups++;
      if (unavailable) throw new Error("sensitive upstream fixture");
      return { matched: true, indicatorType: "domain", confidence: .9 };
    }
  }));
  const post = (path, data, cookie) => fetch(base + path, { method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(data) });
  const login = async role => (await post("/api/auth/login", { email: role + "@example.invalid", password: "fixture" })).headers.get("set-cookie").split(";")[0];
  assert.equal((await post("/api/security/indicators/check", { value: "sample.example.invalid" })).status, 401);
  assert.equal((await post("/api/security/indicators/check", { value: "sample.example.invalid" }, await login("employee"))).status, 403);
  const cookie = await login("admin");
  const response = await post("/api/security/indicators/check", { value: "sample.example.invalid" }, cookie);
  assert.equal(response.status, 200);
  assert.equal(lookups, 1);
  assert.deepEqual(incidents, [{ type: "THREAT_INDICATOR_MATCH", severity: "high", role: "admin" }]);
  assert.equal(JSON.stringify(audit).includes("sample.example.invalid"), false);
  unavailable = true;
  const failure = await post("/api/security/indicators/check", { value: "sample.example.invalid" }, cookie);
  assert.equal(failure.status, 503);
  assert.equal((await failure.json()).code, "THREAT_INTEL_UNAVAILABLE");
  assert.equal(incidents.length, 1);
});

test("SIEM retries use the durable event ID and an allowlist of fields", async () => {
  const delivered = [];
  const row = { event_id: "b8880ae2-03ed-424e-96ce-ec304676b718", event_type: "PROMPT_BLOCKED", severity: "high",
    occurred_at: "2026-01-01", attempts: 0, prompt: "sensitive fixture", email: "private@example.invalid" };
  const client = { async query(sql, args) {
    if (sql.includes("FOR UPDATE SKIP LOCKED")) return { rows: [row] };
    if (sql.includes("UPDATE trustgate_siem_outbox")) delivered.push(args);
    return { rows: [] };
  }, release() {} };
  const pool = { connect: async () => client };
  let body;
  assert.deepEqual(await forwardSiemBatch(pool, "fixture", endpoint, { fetchImpl: async (_url, options) => {
    body = JSON.parse(options.body); return new Response(null, { status: 503 });
  } }), { delivered: 0, deferred: 1 });
  assert.deepEqual(delivered, [[row.event_id, false]]);
  assert.deepEqual(Object.keys(body).sort(), ["eventId", "occurredAt", "schemaVersion", "severity", "tenant", "type"]);
  assert.equal(JSON.stringify(body).includes("private"), false);
  await forwardSiemBatch(pool, "fixture", endpoint, { fetchImpl: async () => new Response(null, { status: 204 }) });
  assert.deepEqual(delivered[1], [row.event_id, true]);
});
