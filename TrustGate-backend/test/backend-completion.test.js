import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "../src/server.js";
import { runRetention, retentionPolicy } from "../src/retention.js";
import { createPostgresAccessAdmin } from "../src/postgres-access-admin.js";
import { createPostgresChatHistory, decodeHistoryCursor } from "../src/postgres-chat-history.js";
import { listenForFetch } from "../test-support/http-server.js";

test("retention defaults, dry-run and bounded tenant-local cleanup", async () => {
  const policy = retentionPolicy({});
  assert.deepEqual(policy, { chatDays: 30, auditDays: 90 });
  assert.throws(() => retentionPolicy({ TRUSTGATE_CHAT_RETENTION_DAYS: "0" }));
  const calls = [];
  const pool = { async query(sql, args) {
    calls.push([sql, args]); return { rows: [{ count: "3" }], rowCount: 3 };
  } };
  assert.deepEqual(await runRetention(pool, policy), { history: { eligible: "3" }, audit: { eligible: "3" } });
  assert.ok(calls.every(([sql]) => !sql.includes("DELETE")));
  assert.deepEqual(calls.map(([, args]) => args), [[30], [90]]);
  await runRetention(pool, policy, { dryRun: false });
  assert.match(calls[2][0], /DELETE FROM trustgate_chat_history/);
  assert.match(calls[3][0], /DELETE FROM trustgate_audit_events/);
  assert.ok(calls.every(([sql]) => !sql.includes("public.")));
});

test("permanent deletion checks archived state and preserves audit metadata transactionally", async () => {
  let archived = null;
  const calls = [];
  const client = { async query(sql) {
    calls.push(sql);
    return { rows: [{ archived_at: archived }], rowCount: 1 };
  }, release() {} };
  const store = await createPostgresAccessAdmin({ async connect() { return client; } }, { migrate: false });
  const actor = { email: "admin@example.invalid", token: "synthetic-token" };
  await assert.rejects(store.deleteArchivedDocument(actor, "test"), { code: "DOCUMENT_ACTIVE" });
  assert.ok(calls.every(sql => !sql.includes("DELETE")));
  archived = new Date();
  calls.length = 0;
  await store.deleteArchivedDocument(actor, "test");
  assert.ok(calls.some(sql => sql.includes("DELETE FROM trustgate_chat_history")));
  assert.ok(calls.some(sql => sql.includes("SET document_id = NULL")));
  assert.match(calls.find(sql => sql.includes("DELETE FROM trustgate_vault_documents")), /archived_at IS NOT NULL/);
  assert.match(calls.at(-2), /INSERT INTO trustgate_audit_events/);
  assert.equal(calls.at(-1), "COMMIT");
});

test("history keyset retains timestamp precision and binds cutoff and owner", async () => {
  const cursorAt = "2026-12-13T03:04:05.123456Z";
  const id = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
  let statement, params;
  const row = { id, cursor_at: cursorAt, mode: "general", question: "Question", answer: "Answer",
    vault_ids: [], catalog_ids: [], created_at: new Date(cursorAt) };
  const history = await createPostgresChatHistory({ async query(sql, values) {
    statement = sql; params = values; return { rows: [row, row] };
  } }, { migrate: false, retentionDays: 30 });
  const scope = { email: "user@example.invalid", role: "employee", mode: "general" };
  const first = await history.list({ ...scope, page: { cursor: null, limit: 1 } });
  assert.equal(first.history.length, 1);
  assert.deepEqual(decodeHistoryCursor(first.nextCursor), [cursorAt, id]);
  await history.list({ ...scope, page: { cursor: [cursorAt, id], limit: 1 } });
  assert.match(statement, /\(h.created_at, h.id\) </);
  assert.deepEqual(params.slice(5), [30, cursorAt, id, 2]);
  assert.equal(params[2], scope.email);
});

test("workspace endpoints are tenant-bound and MFA recovery regeneration clears the session", async t => {
  let updated = 0;
  let calls = [];
  const base = await listenForFetch(t, createServer({
    organization: "sample", accountSource: "postgres",
    sessionStore: { async create() {}, async get() { return { role: "admin", email: "admin@example.invalid", version: 0, expiresAt: Date.now() + 60000 }; } },
    authenticate: async email => ({ email, role: "admin", version: 0 }),
    accessAdmin: {
      async workspace(slug) { return { slug, name: "Sample", version: 0 }; },
      async updateWorkspace(_actor, slug, data) { updated++; return { slug, ...data }; },
      async listUsers(after, filter) { calls.push([after, filter]); return []; }
    },
    mfa: { async status() { return { enabled: true, recoveryCodesRemaining: 2 }; },
      async verify(_account, input, action) {
        assert.equal(action, "regenerate"); assert.equal(input.otp, "123456");
        return { status: "ok", recoveryCodes: ["synthetic"] };
      } }
  }));
  const request = (path, method = "GET", body) => fetch(base + path, {
    method, headers: { Cookie: `trustgate_session=${"x".repeat(43)}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  assert.equal((await (await request("/api/workspaces")).json()).workspaces[0].slug, "sample");
  assert.equal((await request("/api/workspaces/other", "PATCH", { name: "Other", version: 0 })).status, 404);
  assert.equal((await request("/api/workspaces", "POST", { name: "Other" })).status, 404);
  assert.equal((await request("/api/workspaces/sample", "PATCH", { name: "New", version: 0 })).status, 200);
  assert.equal(updated, 1);
  assert.equal((await request("/api/workspaces/sample/members?status=suspended&search=USER&limit=2")).status, 200);
  assert.deepEqual(calls, [["", { search: "user", role: null, active: false, limit: 3 }]]);
  assert.equal((await (await request("/api/auth/mfa/status")).json()).enabled, true);
  const regenerated = await request("/api/auth/mfa/recovery-codes", "POST", { password: "fake", otp: "123456" });
  assert.equal(regenerated.status, 200);
  assert.match(regenerated.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal(regenerated.headers.get("cache-control"), "no-store");
});
