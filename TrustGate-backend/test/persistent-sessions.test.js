import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { listenForFetch } from "../test-support/http-server.js";
import { createPostgresSessionStore } from "../src/postgres-sessions.js";
import { createServer } from "../src/server.js";

test("PostgreSQL session operations bind only hashed tokens and enforce expiry and current account policy", async () => {
  const calls = [];
  const query = async (sql, params = []) => {
    calls.push({ sql, params });
    return { rows: [{ active: 0 }], rowCount: 1 };
  };
  const store = await createPostgresSessionStore({ query, async connect() { return { query, release() {} }; } }, { network: true });
  const token = "synthetic-current-token";
  const previous = "synthetic-previous-token";
  const account = { email: "admin@example.invalid", role: "admin", expiresAt: Date.now() + 60000, chatRevision: 0 };
  await store.create(token, account, 300, previous);
  await store.get(token);
  await store.update(token, account, 0);
  await store.reset(token);
  await store.delete(token);
  const hash = value => createHash("sha256").update(value).digest("hex");
  assert.ok(calls.some(call => call.sql.includes("pg_advisory_xact_lock")));
  assert.ok(calls.some(call => call.sql.includes("DELETE") && call.params[0] === hash(previous)));
  assert.equal(calls.filter(call => call.params[0] === hash(token)).length, 5);
  assert.ok(calls.every(call => !call.params.includes(token) && !call.params.includes(previous)));
  const lookup = calls.find(call => call.sql.includes("JOIN trustgate_accounts"));
  assert.match(lookup.sql, /a\.role/);
  assert.match(lookup.sql, /a\.password_policy = 'network'/);
  assert.match(lookup.sql, /s\.expires_at > clock_timestamp\(\)/);
  assert.ok(calls.some(call => call.sql.includes("chat_revision = $4")));
});

test("independent servers share persistent auth, revalidate roles and alerts, and fail closed on outage", async (t) => {
  const sessions = new Map();
  let role = "admin";
  let unavailable = false;
  let time = Date.now();
  const sessionStore = {
    async create(token, session, _limit, previous) {
      if (previous) sessions.delete(previous);
      sessions.set(token, session);
    },
    async get(token) {
      if (unavailable) throw new Error("synthetic storage failure");
      const session = sessions.get(token);
      return session && { ...session, role };
    },
    async delete(token) {
      if (unavailable) throw new Error("synthetic storage failure");
      sessions.delete(token);
    }
  };
  const options = {
    accountSource: "postgres", secureCookies: true, sessionStore, now: () => time,
    authenticate: async email => ({ email, role }),
    knowledge: { async listIncidents() { role = "intern"; return [{ id: "1", type: "FILE_REJECTED" }]; } }
  };
  const first = await listenForFetch(t, createServer(options));
  const replacement = await listenForFetch(t, createServer(options));
  async function login(cookie) {
    const response = await fetch(first + "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify({ email: "admin@example.invalid", password: "synthetic password" })
    });
    assert.equal(response.status, 200);
    const header = response.headers.get("set-cookie");
    assert.match(header, /HttpOnly; SameSite=Strict; Max-Age=1800; Secure/);
    await response.arrayBuffer();
    return header.split(";")[0];
  }
  const request = (path, cookie, method = "GET") => fetch(replacement + path, { method, headers: { Cookie: cookie } });
  const oldCookie = await login();
  const cookie = await login(oldCookie);
  assert.equal((await request("/api/auth/me", oldCookie)).status, 401);
  assert.equal((await (await request("/api/auth/me", cookie)).json()).user.role, "admin");
  const stream = await request("/api/security/alerts", cookie);
  assert.equal(stream.status, 200);
  assert.equal(await stream.text(), ": connected\n\n");
  assert.equal((await (await request("/api/auth/me", cookie)).json()).user.role, "intern");
  assert.equal((await request("/api/security/alerts", cookie)).status, 403);
  unavailable = true;
  assert.equal((await request("/api/auth/me", cookie)).status, 503);
  const failedLogout = await request("/api/auth/logout", cookie, "POST");
  assert.equal(failedLogout.status, 503);
  assert.equal(failedLogout.headers.has("set-cookie"), false);
  unavailable = false;
  assert.equal((await request("/api/auth/logout", cookie, "POST")).status, 204);
  assert.equal((await request("/api/auth/me", cookie)).status, 401);
  const expiring = await login();
  time += 30 * 60 * 1000;
  assert.equal((await request("/api/auth/me", expiring)).status, 401);
});
