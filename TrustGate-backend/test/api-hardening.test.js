import assert from "node:assert/strict";
import { test } from "node:test";
import { clientAddress, createPostgresRateLimiter, trustedProxyAddresses } from "../src/api-security.js";
import { migrationEnvironment, postgresTls } from "../src/postgres-accounts.js";
import { createServer } from "../src/server.js";
import { listenForFetch } from "../test-support/http-server.js";

test("proxy attribution walks only trusted peers and canonicalizes mapped addresses", () => {
  const trusted = trustedProxyAddresses("127.0.0.1, 192.0.2.10");
  const request = (remoteAddress, forwarded) => ({ socket: { remoteAddress }, headers: { "x-forwarded-for": forwarded } });
  assert.equal(clientAddress(request("192.0.2.6", "198.51.100.2"), trusted), "192.0.2.6");
  assert.equal(clientAddress(request("::ffff:127.0.0.1", "198.51.100.9, 192.0.2.6, 192.0.2.10"), trusted), "192.0.2.6");
  assert.equal(clientAddress(request("127.0.0.1", "invalid, 192.0.2.10"), trusted), "127.0.0.1");
  assert.throws(() => trustedProxyAddresses("0.0.0.0/0"));
});

test("database TLS requires certificate verification and migration identity differs from runtime", () => {
  assert.throws(() => postgresTls({}, true), { code: "DB_TLS_REQUIRED" });
  assert.throws(() => postgresTls({ PGSSLMODE: "require" }), { code: "DB_TLS_REQUIRED" });
  assert.deepEqual(postgresTls({ PGSSLMODE: "verify-full" }, true), { rejectUnauthorized: true, minVersion: "TLSv1.2" });
  assert.throws(() => migrationEnvironment({ PGUSER: "runtime", PGMIGRATEUSER: "runtime" }), { code: "MIGRATION_DB_USER" });
  assert.equal(migrationEnvironment({ PGUSER: "runtime", PGMIGRATEUSER: "migration" }).PGUSER, "migration");
});

test("shared limiter binds pseudonymous tenant and account buckets without runtime DDL", async () => {
  const binds = [];
  const limiter = await createPostgresRateLimiter({
    async query(sql, params) {
      assert.doesNotMatch(sql, /CREATE TABLE/);
      if (!params) return {};
      binds.push(params);
      assert.match(sql, /ON CONFLICT \(bucket, window_id\) DO UPDATE/);
      return { rowCount: binds.length === 3 ? 0 : params[0].length };
    }
  }, { key: "synthetic-fixture-key".repeat(2) });
  const account = "account@example.invalid";
  assert.equal(await limiter({ group: "login", account, organization: "one" }), true);
  assert.equal(await limiter({ group: "login", account, organization: "two" }), true);
  assert.equal(await limiter({ group: "login", client: "192.0.2.4", organization: "one" }), false);
  assert.notEqual(binds[0][0][0], binds[1][0][0]);
  assert.deepEqual(binds[0][1], [8]);
  assert.equal(binds[2][0].length, 2);
  assert.doesNotMatch(JSON.stringify(binds), /account@example|192\.0\.2\.4/);
});

test("hardened scope updates require versions and rate-store failure denies access", async t => {
  let outage = false;
  let overBudget = false;
  const seen = [];
  const base = await listenForFetch(t, createServer({
    accountSource: "postgres", authenticate: async () => null,
    sessionStore: { async get() { return { email: "admin@example.invalid", role: "admin", expiresAt: Date.now() + 10000 }; } },
    organization: "synthetic", hardenedScopes: true, vault: {}, accessAdmin: {
      async updateUser(_actor, _email, patch) { assert.equal(patch.version, 7); }
    },
    async rateLimiter(input) {
      seen.push(input);
      if (outage) throw new Error("synthetic database failure");
      return !overBudget;
    }
  }));
  const update = (extra, headers = {}) => fetch(base + "/api/admin/account-scopes", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: `trustgate_session=${"A".repeat(43)}`, ...headers },
    body: JSON.stringify({ email: "user@example.invalid", scopes: [], ...extra })
  });
  const missing = await update({});
  assert.equal(missing.status, 428);
  assert.equal(missing.headers.get("x-frame-options"), "DENY");
  assert.equal((await update({ version: 7 })).status, 200);
  assert.ok(seen.some(entry => entry.group === "admin" && entry.account === "admin@example.invalid" && entry.organization === "synthetic"));
  assert.equal((await update({ version: 7 }, { "Sec-Fetch-Site": "cross-site" })).status, 403);
  overBudget = true;
  const limited = await update({ version: 7 });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  outage = true;
  const unavailable = await update({ version: 7 });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).code, "RATE_LIMIT_UNAVAILABLE");
});
