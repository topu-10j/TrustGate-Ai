import assert from "node:assert/strict";
import { createServer as httpServer } from "node:http";
import { test } from "node:test";
import { createServer } from "../src/server.js";
import { organizationRequestHandler } from "../src/organization-backend.js";
import { createOrganizationPool } from "../src/postgres-organizations.js";
import { base32, createPostgresMfa, totp } from "../src/postgres-mfa.js";
import { listenForFetch } from "../test-support/http-server.js";

test("organization routing ignores client tenant overrides on protected requests", async t => {
  const first = "A".repeat(43);
  const second = "B".repeat(43);
  const handlers = new Map();
  for (const [organization, token] of [["default", first], ["north", second]]) {
    handlers.set(organization, createServer({
      organization, accountSource: "postgres", authenticate: async () => null,
      sessionStore: { async get(candidate) {
        if (candidate === token) return { role: "employee", email: "shared@example.invalid", expiresAt: Date.now() + 60000 };
      } },
      vault: { async listReadable() { return [{ id: "same-id", title: organization }]; } }
    }).listeners("request")[0]);
  }
  const base = await listenForFetch(t, httpServer(organizationRequestHandler({
    async resolve(token) { return token === second ? "north" : "default"; }
  }, handlers)));
  for (const [token, expected] of [[first, "default"], [second, "north"]]) {
    const response = await fetch(base + "/api/documents?organization=north", {
      headers: { Cookie: `trustgate_session=${token}`, "X-Organization": "north" }
    });
    assert.deepEqual(await response.json(), { documents: [{ id: "same-id", title: expected }] });
  }
  const scopedPool = createOrganizationPool("synthetic", "north");
  assert.equal(scopedPool.options.options, "-c search_path=trustgate_org_north,pg_temp");
  await scopedPool.end();
  assert.throws(() => createOrganizationPool("synthetic", "north,public"));
});

test("password authentication cannot mint a session before MFA, including on tenant switch", async t => {
  const current = "A".repeat(43);
  const account = { role: "admin", email: "admin@example.invalid", version: 3 };
  const authenticate = async () => account;
  let issued = 0;
  const sessionStore = {
    async create() { issued++; },
    async get(token) { if (token === current) return { ...account, expiresAt: Date.now() + 60000 }; }
  };
  const mfa = { async verify(_account, { otp }) {
    return { status: otp === "123456" ? "ok" : otp ? "invalid" : "required" };
  } };
  const base = await listenForFetch(t, createServer({
    accountSource: "postgres", organization: "default", authenticate, sessionStore, mfa,
    organizationService: slug => slug === "north" ? { authenticate, sessionStore, mfa } : undefined
  }));
  const send = (path, body, cookie) => fetch(base + path, {
    method: "POST", headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body)
  });
  const login = { email: account.email, password: "synthetic password" };
  const headers = `trustgate_session=${current}`;
  for (const response of [
    await send("/api/auth/login", login),
    await send("/api/auth/login", { ...login, otp: "000000" }),
    await send("/api/auth/organization", { organization: "north", password: login.password }, headers)
  ]) {
    assert.equal(response.status, 401);
    assert.equal(response.headers.has("set-cookie"), false);
  }
  assert.equal(issued, 0);
  assert.equal((await send("/api/auth/login", { ...login, otp: "123456" })).status, 200);
  assert.equal(issued, 1);
});

test("TOTP uses RFC 6238 vectors and persists replay and recovery-code consumption", async () => {
  const standard = Buffer.from("12345678901234567890");
  assert.equal(totp(standard, 1, 8), "94287082");
  assert.equal(base32(Buffer.from("foo")), "MZXW6");
  let time = 1_800_000;
  let record;
  const client = {
    async query(sql, args = []) {
      if (sql.includes("INSERT INTO trustgate_mfa")) record = {
        pending_secret: args[1], pending_until: args[2], last_step: -1, attempts: 0, window_start: 0
      };
      if (sql.includes("SELECT * FROM trustgate_mfa")) return { rows: [record] };
      if (sql.includes("enabled_secret = pending_secret")) {
        Object.assign(record, { enabled_secret: record.pending_secret, recovery_hashes: args[1], last_step: args[2] });
      }
      if (sql.includes("array_remove")) {
        if (args[1] !== null) record.last_step = args[1];
        record.recovery_hashes = record.recovery_hashes.filter(hash => hash !== args[2]);
      }
      if (sql.includes("SET attempts = $2")) Object.assign(record, { attempts: args[1], window_start: args[2] });
      return { rowCount: 1, rows: [] };
    },
    release() {}
  };
  const store = await createPostgresMfa({ query: client.query, async connect() { return client; } },
    { key: Buffer.alloc(32, 7).toString("base64"), now: () => time });
  const account = { email: "synthetic@example.invalid", version: 0 };
  const enrollment = await store.start(account);
  assert.equal(enrollment.status, "ok");
  assert.notEqual(record.pending_secret, enrollment.secret);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...enrollment.secret].map(letter => alphabet.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const secret = Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
  const code = totp(secret, time / 30000);
  const enabled = await store.verify(account, { otp: code }, "confirm");
  assert.equal(enabled.recoveryCodes.length, 10);
  assert.ok(enabled.recoveryCodes.every(value => !record.recovery_hashes.includes(value)));
  assert.equal((await store.verify(account, { otp: code })).status, "invalid");
  time += 30_000;
  assert.equal((await store.verify(account, { otp: totp(secret, time / 30000) })).status, "ok");
  const recoveryCode = enabled.recoveryCodes[0];
  assert.equal((await store.verify(account, { recoveryCode })).status, "ok");
  assert.equal((await store.verify(account, { recoveryCode })).status, "invalid");
});
