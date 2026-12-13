import assert from "node:assert/strict";
import { test } from "node:test";
import { createPostgresAccessAdmin } from "../src/postgres-access-admin.js";
import { createServer } from "../src/server.js";
import { listenForFetch } from "../test-support/http-server.js";

test("account updates lock, protect the last admin, reject stale scopes and revoke sessions atomically", async () => {
  const statements = [];
  const client = {
    async query(sql, params = []) {
      statements.push({ sql, params });
      if (sql.includes("SELECT role, active, version")) return { rows: [{ role: "admin", active: true, version: 2 }] };
      if (sql.includes("email <>")) return { rowCount: 0 };
      return { rowCount: 1, rows: [{ version: 3 }] };
    },
    release() {}
  };
  const store = await createPostgresAccessAdmin({ async connect() { return client; } });
  const actor = { email: "admin@example.invalid", token: "synthetic cookie" };
  statements.length = 0;
  await assert.rejects(store.updateUser(actor, actor.email, { version: 2, active: false }), { code: "LAST_ADMIN" });
  assert.equal(statements.at(-1).sql, "ROLLBACK");
  await assert.rejects(store.updateUser(actor, actor.email, { version: 1, scopes: [] }), { code: "STALE_VERSION" });
  assert.equal(statements.at(-1).sql, "ROLLBACK");
  statements.length = 0;
  await store.updateUser(actor, actor.email, { version: 2, scopes: [{ kind: "project", value: "synthetic" }] });
  assert.match(statements[1].sql, /pg_advisory_xact_lock/);
  assert.ok(statements.some(({ sql }) => sql.includes("FOR UPDATE")));
  assert.ok(statements.some(({ sql }) => sql.includes("DELETE FROM trustgate_sessions")));
  assert.match(statements.at(-2).sql, /INSERT INTO trustgate_audit_events/);
  assert.equal(statements.at(-1).sql, "COMMIT");
  assert.ok(statements.every(({ params }) => !params.includes(actor.token)));
});

test("custom roles default to deny and cannot delegate account management or Vault reclassification", async t => {
  const token = "A".repeat(43);
  const session = { email: "user@example.invalid", role: "reviewer", expiresAt: Date.now() + 60000, permissions: ["vault.read", "document.employee"] };
  const base = await listenForFetch(t, createServer({
    accountSource: "postgres",
    authenticate: async () => null,
    sessionStore: { async get() { return session; } },
    accessAdmin: { async saveRole() { assert.fail("Invalid grant reached storage"); } },
    vault: {
      async listReadable(role, email, permissions) {
        assert.equal(role, "reviewer");
        assert.equal(email, session.email);
        assert.deepEqual(permissions, ["vault.read", "document.employee"]);
        return [];
      }
    }
  }));
  const request = (path, method = "GET", data) => fetch(base + path, {
    method,
    headers: { Cookie: `trustgate_session=${token}`, "Content-Type": "application/json" },
    ...(data ? { body: JSON.stringify(data) } : {})
  });
  assert.equal((await request("/api/admin/users")).status, 403);
  assert.equal((await request("/api/vault/documents")).status, 403);
  assert.equal((await request("/api/audit")).status, 403);
  assert.equal((await request("/api/documents")).status, 200);
  session.permissions = [];
  assert.equal((await request("/api/documents")).status, 403);
  session.role = "admin";
  assert.equal((await request("/api/admin/roles", "POST", { name: "reviewer", permissions: ["vault.manage"] })).status, 400);
});
