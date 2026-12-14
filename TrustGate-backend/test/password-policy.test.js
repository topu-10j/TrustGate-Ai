import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { deploymentConfig } from "../src/deployment.js";
import { createAccountAuthenticator, makeLocalAccount, validCredentials } from "../src/local-accounts.js";
import { configuredPasswordPolicy, validNewPassword } from "../src/password-policy.js";
import { createPostgresAccessAdmin } from "../src/postgres-access-admin.js";
import { createPostgresAuthenticator, initializePostgresAccounts, requireNetworkAccounts, rotateNetworkAccounts } from "../src/postgres-accounts.js";
import { createPostgresSessionStore } from "../src/postgres-sessions.js";
import { createServer } from "../src/server.js";
import { listenForFetch } from "../test-support/http-server.js";

const demo = configuredPasswordPolicy({ NODE_ENV: "development", TRUSTGATE_PASSWORD_POLICY: "demo" });
const strong = configuredPasswordPolicy({ NODE_ENV: "production" });
const email = "synthetic@example.invalid";
const four = "aB!7";
const long = "synthetic-example-credential";

test("new password validation counts characters and preserves the UTF-8 byte cap", async () => {
  for (const [password, accepted] of [["aB!", false], [four, true], [long, true], ["", false],
    ["x".repeat(256), true], ["x".repeat(257), false], ["é".repeat(129), false], ["💡".repeat(3), false], ["💡".repeat(4), true]]) {
    assert.equal(validNewPassword(password, demo), accepted);
  }
  assert.equal(validNewPassword(four, strong), false);
  assert.equal(validNewPassword("x".repeat(15), strong), false);
  assert.equal(validNewPassword("x".repeat(16), strong), true);
  await assert.rejects(makeLocalAccount(email, "employee", "aB!", demo), /at least 4 characters/);
  await assert.rejects(makeLocalAccount(email, "employee", four), /at least 16 characters/);
  const record = await makeLocalAccount(email, "employee", four, demo);
  assert(!JSON.stringify(record).includes(`"${four}"`));
  assert.deepEqual(await createAccountAuthenticator([record])(email, four), { email, role: "employee" });
});

test("password creation and verification reject malformed Unicode without rejecting valid Unicode", async () => {
  const password = "x".repeat(15) + "\uFFFD";
  const record = await makeLocalAccount(email, "employee", password);
  const authenticate = createAccountAuthenticator([record]);
  assert.deepEqual(await authenticate(email, password), { email, role: "employee" });
  for (const surrogate of ["\uD800", "\uDC00"]) {
    const malformed = "x".repeat(15) + surrogate;
    assert.deepEqual(Buffer.from(malformed), Buffer.from(password));
    assert.equal(validNewPassword(malformed, strong), false);
    assert.equal(validNewPassword("abc" + surrogate, demo), false);
    assert.equal(validCredentials(email, malformed), false);
    await assert.rejects(makeLocalAccount(email, "employee", malformed));
    assert.equal(await authenticate(email, malformed), null);
  }
});

test("the application and all interactive setup entry points reject demo policy in production", () => {
  const env = { ...process.env, NODE_ENV: "production", TRUSTGATE_PASSWORD_POLICY: "demo" };
  assert.throws(() => deploymentConfig(env, true), { code: "INVALID_PASSWORD_POLICY" });
  assert.throws(() => configuredPasswordPolicy({ TRUSTGATE_PASSWORD_POLICY: "demo" }), { code: "INVALID_PASSWORD_POLICY" });
  assert.throws(() => configuredPasswordPolicy({ TRUSTGATE_PASSWORD_POLICY: "demoo" }), { code: "INVALID_PASSWORD_POLICY" });
  const networkDemo = deploymentConfig({ NODE_ENV: "development", TRUSTGATE_PASSWORD_POLICY: "demo", TRUSTGATE_BIND_HOST: "0.0.0.0",
    TRUSTGATE_ALLOWED_HOSTS: "example.invalid", FRONTEND_ORIGIN: "https://example.invalid" }, true);
  assert.equal(networkDemo.passwordPolicy, demo);
  assert.equal(networkDemo.secureCookies, true);
  for (const args of [["scripts/setup-login.js"], ["scripts/setup-postgres.js"], ["scripts/setup-postgres.js", "--network"],
    ["scripts/create-organization.js"]]) {
    const result = spawnSync(process.execPath, args, { env, cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Demo password policy.*disabled in production/);
  }
});

test("Admin and workspace create/reset share validation, persist the policy marker and revoke reset sessions", async t => {
  const calls = [];
  const client = {
    async query(sql, args = []) {
      calls.push({ sql, args });
      return { rowCount: 1, rows: [{ email, role: "employee", active: true, version: 0 }] };
    },
    release() {}
  };
  const token = "A".repeat(43);
  async function app(passwordPolicy) {
    const accessAdmin = await createPostgresAccessAdmin({ async connect() { return client; } }, { migrate: false, passwordPolicy });
    return listenForFetch(t, createServer({ passwordPolicy, accessAdmin, organization: "sample", accountSource: "postgres",
      authenticate: async () => null, sessionStore: { async get() { return { email: "admin@example.invalid", role: "admin", expiresAt: Date.now() + 60000 }; } } }));
  }
  const base = await app(demo);
  const routes = ["/api/admin/users", "/api/workspaces/sample/members"];
  async function submit(origin, path, password, reset = false) {
    return fetch(origin + path, { method: "POST", headers: { Cookie: `trustgate_session=${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(reset ? { password, version: 0 } : { email, role: "employee", password }) });
  }
  for (const path of routes) {
    for (const reset of [false, true]) {
      const endpoint = reset ? `${path}/${encodeURIComponent(email)}/password-reset` : path;
      for (const password of ["aB!", "", "é".repeat(129)]) {
        const before = calls.length;
        const response = await submit(base, endpoint, password, reset);
        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { code: "INVALID_CREDENTIALS_FORMAT",
          message: "Password must be at least 4 characters and at most 256 UTF-8 bytes." });
        assert.equal(calls.length, before);
      }
      assert.equal((await submit(base, endpoint, four, reset)).status, reset ? 200 : 201);
    }
  }
  const demoWrites = calls.filter(({ sql }) => /(?:INSERT INTO|UPDATE) trustgate_accounts/.test(sql));
  assert.equal(demoWrites.length, 4);
  assert(demoWrites.every(({ args }) => args.at(-1) === "demo" && !args.includes(four)));
  assert.equal(calls.filter(({ sql }) => sql.includes("DELETE FROM trustgate_sessions")).length, 2);

  const production = await app(strong);
  const short = await submit(production, routes[0], four);
  assert.equal(short.status, 400);
  assert.match((await short.json()).message, /at least 16 characters/);
  assert.equal((await submit(production, routes[0], long)).status, 201);
  assert.equal(calls.findLast(({ sql }) => sql.includes("INSERT INTO trustgate_accounts")).args.at(-1), "network");
});

test("PostgreSQL provisioning and rotation label demo credentials and strong network login and sessions exclude them", async () => {
  const calls = [];
  const client = {
    async query(sql, args = []) {
      calls.push({ sql, args });
      if (sql.includes("AS weak")) return { rows: [{ weak: sql.includes("'demo'") ? 0 : 1 }] };
      if (sql.includes("AS has_sessions")) return { rows: [{ has_sessions: true }] };
      return { rows: [], rowCount: 1 };
    },
    release() {}
  };
  const pool = { query: client.query, async connect() { return client; } };
  const record = await makeLocalAccount(email, "employee", four, demo);
  await initializePostgresAccounts(client, [record], demo);
  await rotateNetworkAccounts(pool, [record], demo);
  assert(calls.filter(({ sql }) => /(?:INSERT INTO|UPDATE) trustgate_accounts/.test(sql))
    .every(({ args }) => args.at(-1) === "demo" && !args.includes(four)));
  assert(calls.some(({ sql }) => sql.includes("DELETE FROM trustgate_sessions")));
  await requireNetworkAccounts(pool, { migrate: false, passwordPolicy: demo });
  await assert.rejects(requireNetworkAccounts(pool, { migrate: false }), { code: "NETWORK_PASSWORDS_REQUIRED" });
  for (const policy of [demo, strong]) {
    const allowed = policy === demo ? /password_policy IN \('network', 'demo'\)/ : /password_policy = 'network'/;
    const authenticate = createPostgresAuthenticator(pool, { network: true, passwordPolicy: policy });
    await authenticate(email, four);
    assert.match(calls.at(-1).sql, allowed);
    const store = await createPostgresSessionStore(pool, { migrate: false, network: true, passwordPolicy: policy });
    await store.get("synthetic");
    assert.match(calls.at(-1).sql, allowed);
  }
});
