import assert from "node:assert/strict";
import { test } from "node:test";
import { createPostgresSessionStore } from "../src/postgres-sessions.js";

function fakePool({ activeSessions = 0, allowed = true, sessionRow } = {}) {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, values) {
      calls.push({ sql: sql.trim(), values });
      if (sql.includes("SELECT count(*)")) {
        return { rows: [{ active: activeSessions }] };
      }
      return { rows: [] };
    },
    release() { released = true; }
  };
  const pool = {
    calls,
    get released() { return released; },
    async connect() { return client; },
    async query(sql, values) {
      calls.push({ sql: sql.trim(), values });
      if (sql.includes("RETURNING attempt_count <= $2")) {
        return { rows: [{ allowed }] };
      }
      if (sql.includes("SELECT email, role, expires_at")) {
        return { rows: sessionRow ? [sessionRow] : [] };
      }
      if (sql.includes("UPDATE trustgate_sessions")) return { rowCount: 1, rows: [] };
      return { rowCount: 1, rows: [] };
    }
  };
  return pool;
}

test("PostgreSQL session state hashes opaque tokens and maps persistent session fields", async () => {
  const row = {
    email: "admin@trustgate.example",
    role: "admin",
    expires_at: new Date("2026-01-01T00:30:00.000Z"),
    chat_revision: 3,
    last_question: "approved follow-up"
  };
  const pool = fakePool({ sessionRow: row });
  const store = await createPostgresSessionStore(pool);
  const token = "opaque-session-token";

  await store.create(token, {
    email: row.email,
    role: row.role,
    expiresAt: row.expires_at.getTime(),
    chatRevision: row.chat_revision,
    lastQuestion: row.last_question
  }, 300);
  const created = pool.calls.find(({ sql }) => sql.includes("INSERT INTO trustgate_sessions"));
  assert.ok(created);
  assert.notEqual(created.values[0], token);
  assert.match(created.values[0], /^[a-f0-9]{64}$/);
  assert.ok(pool.calls.some(({ sql }) => sql.includes("DELETE FROM trustgate_sessions WHERE expires_at")));
  assert.ok(pool.calls.some(({ sql }) => sql === "BEGIN"));
  assert.ok(pool.calls.some(({ sql }) => /pg_advisory_xact_lock/.test(sql)));
  assert.equal(pool.calls.at(-1).sql, "COMMIT");
  assert.equal(pool.released, true);

  assert.deepEqual(await store.get(token), {
    email: row.email,
    role: row.role,
    expiresAt: row.expires_at.getTime(),
    chatRevision: 3,
    lastQuestion: "approved follow-up"
  });
  const lookup = pool.calls.find(({ sql }) => sql.includes("WHERE token_hash = $1"));
  assert.ok(lookup);
  assert.equal(lookup.values[0], created.values[0]);
});

test("PostgreSQL session cap is enforced transactionally across instances", async () => {
  const pool = fakePool({ activeSessions: 300 });
  const store = await createPostgresSessionStore(pool);

  await assert.rejects(
    store.create("token", {
      email: "admin@trustgate.example",
      role: "admin",
      expiresAt: Date.now() + 60_000,
      chatRevision: 0
    }, 300),
    { code: "SESSION_LIMIT" }
  );
  assert.equal(pool.calls.at(-1).sql, "ROLLBACK");
  assert.equal(pool.released, true);
});

test("PostgreSQL login throttling uses an atomic shared upsert", async () => {
  const pool = fakePool({ allowed: false });
  const store = await createPostgresSessionStore(pool);

  assert.equal(await store.consumeLoginAttempt(60_000, 8), false);
  const update = pool.calls.find(({ sql }) => sql.includes("ON CONFLICT (bucket)"));
  assert.ok(update);
  assert.match(update.sql, /attempt_count \+ 1/);
  assert.deepEqual(update.values, [60_000, 8]);
});

test("session updates use revision compare-and-set to preserve chat resets", async () => {
  const pool = fakePool();
  const store = await createPostgresSessionStore(pool);

  assert.equal(await store.update("opaque-token", {
    chatRevision: 4,
    lastQuestion: "masked follow-up"
  }, 3), true);
  const update = pool.calls.find(({ sql }) => sql.includes("UPDATE trustgate_sessions"));
  assert.match(update.sql, /chat_revision = \$4/);
  assert.deepEqual(update.values.slice(1), [4, "masked follow-up", 3]);
});
