import assert from "node:assert/strict";
import { test } from "node:test";
import { listenForFetch } from "../test-support/http-server.js";
import { createAccountAuthenticator, makeLocalAccount } from "../src/local-accounts.js";
import { createServer } from "../src/server.js";

async function start(t, options) {
  const server = createServer(options);
  const base = await listenForFetch(t, server);
  return (path, opts) => fetch(base + path, opts);
}

const email = (role) => role + "@trustgate.example";
const password = "test-only-password-123456";
const approvedOrigin = "http://127.0.0.1:5173";
const budget = { message: "What is the confidential budget?" };

function post(body, cookie, origin) {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie && { Cookie: cookie }), ...(origin && { Origin: origin }) },
    body: JSON.stringify(body)
  };
}

function sharedAuthState() {
  const sessions = new Map();
  let loginAttempts = 0;
  return {
    async create(token, session, limit) {
      if (sessions.size >= limit) {
        throw Object.assign(new Error("Session limit reached"), { code: "SESSION_LIMIT" });
      }
      sessions.set(token, { ...session });
    },
    async get(token) {
      const session = sessions.get(token);
      return session ? { ...session } : undefined;
    },
    async delete(token) {
      sessions.delete(token);
    },
    async update(token, session, expectedRevision) {
      const current = sessions.get(token);
      if (!current || current.chatRevision !== expectedRevision) return false;
      sessions.set(token, { ...session });
      return true;
    },
    async consumeLoginAttempt(_windowMs, limit) {
      loginAttempts++;
      return loginAttempts <= limit;
    }
  };
}

test("local login uses stored accounts, not the request role", async (t) => {
  const records = [];
  for (const role of ["intern", "employee", "admin"]) {
    records.push(await makeLocalAccount(email(role), role, password));
  }
  assert.ok(!JSON.stringify(records).includes(password));
  assert.notEqual(records[0].hash, records[1].hash);
  const request = await start(t, { authenticate: createAccountAuthenticator(records) });

  assert.deepEqual(await (await request("/health")).json(), { ok: true, mode: "local-login" });
  assert.equal((await request("/api/demo/session", post({ role: "admin" }))).status, 404);
  assert.equal((await request("/api/auth/me")).status, 401);
  assert.equal((await request("/api/chat", post(budget))).status, 401);
  assert.equal((await request("/api/auth/login", post({ email: email("intern"), password, role: "admin" }))).status, 400);

  const incorrect = await request("/api/auth/login", post({ email: email("intern"), password: "incorrect" }));
  const missing = await request("/api/auth/login", post({ email: email("missing"), password }));
  assert.equal(incorrect.status, 401);
  assert.equal(missing.status, 401);
  assert.deepEqual(await incorrect.json(), await missing.json());

  const cookies = {};
  for (const role of ["intern", "employee", "admin"]) {
    const login = await request("/api/auth/login", post({ email: email(role), password }, undefined, approvedOrigin));
    assert.equal(login.status, 200);
    assert.deepEqual(await login.json(), { user: { email: email(role), role } });
    const setCookie = login.headers.get("set-cookie");
    assert.match(setCookie, /Path=\/api; HttpOnly; SameSite=Strict; Max-Age=1800/);
    assert.equal(login.headers.get("access-control-allow-credentials"), "true");
    assert.equal(login.headers.get("access-control-allow-origin"), approvedOrigin);
    cookies[role] = setCookie.split(";")[0];
    const me = await request("/api/auth/me", { headers: { Cookie: cookies[role] } });
    assert.deepEqual(await me.json(), { user: { email: email(role), role } });

    const budgetResponse = await request("/api/chat", post(budget, cookies[role]));
    assert.equal(budgetResponse.status, role === "admin" ? 200 : 403);
    const audit = await request("/api/audit", { headers: { Cookie: cookies[role] } });
    assert.equal(audit.status, role === "admin" ? 200 : 403);
  }

  const loggedOut = await request("/api/auth/logout", { method: "POST", headers: { Cookie: cookies.admin } });
  assert.equal(loggedOut.status, 204);
  assert.match(loggedOut.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await request("/api/auth/me", { headers: { Cookie: cookies.admin } })).status, 401);
  assert.equal((await request("/api/chat", post(budget, cookies.admin))).status, 401);
});

test("PostgreSQL-backed session revocation is shared across backend instances", async (t) => {
  const state = sharedAuthState();
  const authenticate = async (name) => ({ email: name, role: "admin" });
  const first = await start(t, { authenticate, accountSource: "postgres", sessionStore: state });
  const second = await start(t, { authenticate, accountSource: "postgres", sessionStore: state });
  const login = await first("/api/auth/login", post({ email: email("admin"), password }));
  const cookie = login.headers.get("set-cookie").split(";")[0];

  assert.equal((await second("/api/auth/me", { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await second("/api/auth/logout", { method: "POST", headers: { Cookie: cookie } })).status, 204);
  assert.equal((await first("/api/auth/me", { headers: { Cookie: cookie } })).status, 401);
});

test("PostgreSQL-backed login throttling is shared across backend instances", async (t) => {
  const state = sharedAuthState();
  const authenticate = async () => null;
  const first = await start(t, { authenticate, accountSource: "postgres", sessionStore: state });
  const second = await start(t, { authenticate, accountSource: "postgres", sessionStore: state });

  for (let attempt = 0; attempt < 8; attempt++) {
    const request = attempt % 2 === 0 ? first : second;
    assert.equal(
      (await request("/api/auth/login", post({ email: email("missing"), password }))).status,
      401
    );
  }
  assert.equal(
    (await second("/api/auth/login", post({ email: email("missing"), password }))).status,
    429
  );
});

test("shared session-store failures fail closed without issuing a cookie", async (t) => {
  const request = await start(t, {
    authenticate: async () => ({ email: email("admin"), role: "admin" }),
    accountSource: "postgres",
    sessionStore: {
      async consumeLoginAttempt() { return true; },
      async create() { throw new Error("database details must not escape"); }
    }
  });
  const response = await request("/api/auth/login", post({ email: email("admin"), password }));

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    code: "SESSION_STORE_UNAVAILABLE",
    message: "Sessions are temporarily unavailable."
  });
  assert.equal(response.headers.get("set-cookie"), null);
});

test("shared login limiter failures fail closed without verifying credentials", async (t) => {
  let verified = false;
  const request = await start(t, {
    authenticate: async () => {
      verified = true;
      return null;
    },
    accountSource: "postgres",
    sessionStore: {
      async consumeLoginAttempt() {
        throw new Error("database details must not escape");
      }
    }
  });
  const response = await request("/api/auth/login", post({ email: email("admin"), password }));

  assert.equal(response.status, 503);
  assert.equal(verified, false);
  assert.deepEqual(await response.json(), {
    code: "LOGIN_LIMITER_UNAVAILABLE",
    message: "Login is temporarily unavailable."
  });
});

test("cross-origin login and logout are rejected and login attempts are bounded", async (t) => {
  let now = 0;
  const request = await start(t, { authenticate: async () => null, now: () => now });
  for (const path of ["/api/auth/login", "/api/auth/logout"]) {
    const response = await request(path, post({ email: email("admin"), password }, undefined, "https://untrusted.example"));
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, "ORIGIN_NOT_ALLOWED");
    assert.equal(response.headers.get("set-cookie"), null);
  }
  for (let i = 0; i < 8; i++) {
    assert.equal((await request("/api/auth/login", post({ email: email("missing"), password }))).status, 401);
  }
  assert.equal((await request("/api/auth/login", post({ email: email("missing"), password }))).status, 429);
  now += 60_000;
  assert.equal((await request("/api/auth/login", post({ email: email("missing"), password }))).status, 401);
});

test("signing in with another account revokes the previous cookie, and sessions expire", async (t) => {
  let now = 0;
  const request = await start(t, {
    authenticate: async (name) => ({ email: name, role: name.split("@")[0] }),
    now: () => now
  });
  const login = await request("/api/auth/login", post({ email: email("admin"), password }));
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const intern = await request("/api/auth/login", post({ email: email("intern"), password }, cookie));
  assert.equal(intern.status, 200);
  const internCookie = intern.headers.get("set-cookie").split(";")[0];
  assert.notEqual(internCookie, cookie);
  assert.equal((await request("/api/auth/me", { headers: { Cookie: cookie } })).status, 401);
  const cookieValue = internCookie.split("=")[1];
  assert.equal((await request("/api/auth/me", { headers: { Authorization: "Bearer " + cookieValue } })).status, 401);
  now += 30 * 60 * 1000;
  assert.equal((await request("/api/auth/me", { headers: { Cookie: internCookie } })).status, 401);
});
