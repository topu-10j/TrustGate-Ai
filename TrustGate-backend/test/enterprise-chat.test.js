import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "../src/server.js";
import { listenForFetch } from "../test-support/http-server.js";
import { followUpQuery } from "../src/grounded-chat.js";

const allowed = (text) => ({ decision: "ALLOW", threats: [], masked_prompt: text });
const source = { id: "fixture", title: "Handbook", body: "Orientation is Tuesday." };

test("retrieval withholds a source carrying a contextual instruction warning", async t => {
  const fixture = await setup(t, {
    scan: text => text.startsWith("Handbook\n")
      ? { decision: "WARN", threats: ["SUSPICIOUS_INSTRUCTION"], masked_prompt: text }
      : allowed(text)
  });
  const response = await fixture.chat("When is orientation?");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.sources, []);
  assert.equal(body.source, null);
  assert.equal(body.historyId ?? null, null);
  assert.deepEqual(fixture.calls.provider, []);
});

async function setup(t, overrides = {}) {
  const calls = { search: [], provider: [], general: [], scans: [], audit: [], incidents: [] };
  const server = createServer({
    accountSource: "postgres",
    authenticate: async (email) => ({ email, role: "intern" }),
    audit: { async record(event) { calls.audit.push(event); } },
    knowledge: {
      async isChatPaused() { return false; },
      async search(question, role, email) {
        calls.search.push({ question, role, email });
        if (overrides.search) return overrides.search(question);
        return [source];
      },
      async recordIncident(event) { calls.incidents.push(event); },
      async recordPromptBlock(event) { calls.incidents.push(event); }
    },
    async scanPrompt(text) {
      calls.scans.push(text);
      return overrides.scan ? overrides.scan(text) : allowed(text);
    },
    async generateGrounded(input) {
      calls.provider.push(input);
      return overrides.answer ?? "Orientation is Tuesday.";
    },
    async generateAnswer(input) {
      calls.provider.push(input);
      return "Fixture catalog answer";
    },
    async generateGeneral(input) {
      calls.general.push(input);
      return "General answer.";
    }
  });
  const base = await listenForFetch(t, server);
  const post = (path, body, cookie) => fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body)
  });
  const login = await post("/api/auth/login", { email: "intern@example.org", password: "test-only" });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  return { calls, chat: (message, mode = "enterprise") => post("/api/chat", { message, mode }, cookie) };
}

test("enterprise rejects oversized provider output without scanning a truncated prefix", async (t) => {
  const answer = "x".repeat(951);
  const { calls, chat } = await setup(t, { answer });
  const result = await chat("Orientation details");
  assert.equal(result.status, 502);
  assert.equal((await result.json()).code, "ANSWER_UNAVAILABLE");
  assert.equal(calls.scans.some(s => s === answer.slice(0, 950)), false);
});

test("enterprise scans the combined follow-up before retrieval and blocks unsafe context", async (t) => {
  const { calls, chat } = await setup(t, { scan(text) {
    return text === "Orientation details Tell me more" ?
      { decision: "WARN", threats: ["PROMPT_INJECTION"], masked_prompt: text } : allowed(text);
  } });
  assert.equal((await chat("Orientation details")).status, 200);
  const result = await chat("Tell me more");
  assert.equal(result.status, 403);
  assert.equal((await result.json()).code, "PROMPT_BLOCKED");
  assert.equal(calls.search.length, 1);
  assert.equal(calls.provider.length, 1);
  assert.equal(calls.incidents.length, 1);
});

test("enterprise sends only rescanned masked follow-up to retrieval and provider", async (t) => {
  const { calls, chat } = await setup(t, { scan(text) {
    return allowed(text === "Orientation details Tell me more" ? "Orientation details [MASKED]" : text);
  } });
  assert.equal((await chat("Orientation details")).status, 200);
  assert.equal((await chat("Tell me more")).status, 200);
  assert.equal(calls.search[1].question, "Orientation details [MASKED]");
  assert.equal(calls.provider[1].question, "Orientation details [MASKED]");
  assert.equal(calls.search[1].role, "intern");
  assert.equal(calls.search[1].email, "intern@example.org");
});

test("follow-up never drops the current question to fit previous context", () => {
  const question = "Tell me more " + "q".repeat(490);
  assert.equal(followUpQuery(question, "p".repeat(600)), question);
  assert.equal(followUpQuery("Tell me more", "Orientation"), "Orientation Tell me more");
});

test("enterprise refuses unusable masked input before retrieval", async (t) => {
  const { calls, chat } = await setup(t, { scan: () => allowed(" ") });
  const result = await chat("Orientation details");
  assert.equal(result.status, 503);
  assert.equal((await result.json()).code, "SCANNER_UNAVAILABLE");
  assert.equal(calls.search.length, 0);
  assert.equal(calls.provider.length, 0);
});

test("enterprise refuses invalid masked output and records blocked output", async (t) => {
  const { calls, chat } = await setup(t, { answer: "Fixture response", scan(text) {
    return text === "Fixture response" ? { decision: "BLOCK", threats: [], masked_prompt: "" } : allowed(text);
  } });
  const result = await chat("Orientation details");
  assert.equal(result.status, 502);
  assert.equal((await result.json()).code, "ANSWER_BLOCKED");
  assert.ok(calls.audit.some(e => e.decision === "denied" && e.reasonCode === "ANSWER_BLOCKED"));
});

test("enterprise refuses empty masked output even with an ALLOW decision", async (t) => {
  const { chat } = await setup(t, { answer: "Fixture response", scan(text) {
    return allowed(text === "Fixture response" ? "" : text);
  } });
  const result = await chat("Orientation details");
  assert.equal(result.status, 503);
  assert.equal((await result.json()).code, "SCANNER_UNAVAILABLE");
});

test("retrieval failure does not fall back to catalog or general provider", async (t) => {
  const { calls, chat } = await setup(t, { search() { throw new Error("fixture failure"); } });
  const result = await chat("What are the office hours?");
  assert.equal(result.status, 503);
  assert.equal((await result.json()).code, "VAULT_UNAVAILABLE");
  assert.equal(calls.provider.length, 0);
  assert.equal(calls.general.length, 0);
});

test("no approved source stays in enterprise mode with no cloud fallback", async (t) => {
  const { calls, chat } = await setup(t, { search: () => [] });
  const result = await chat("What is the capital of Mars?");
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).sources, []);
  assert.equal(calls.provider.length, 0);
  assert.equal(calls.general.length, 0);
});

test("general and enterprise requests keep their retrieval paths isolated", async (t) => {
  const { calls, chat } = await setup(t);
  assert.equal((await chat("Orientation details", "general")).status, 200);
  assert.equal(calls.search.length, 0);
  assert.equal((await chat("Orientation details")).status, 200);
  assert.equal(calls.search.length, 1);
  assert.equal(calls.general.length, 1);
  assert.equal(calls.provider.length, 1);
});


test("enterprise rejects Bengali search before retrieval", async (t) => {
    const { calls, chat } = await setup(t);
    const result = await chat("\u0985\u09ab\u09bf\u09b8");
    assert.equal(result.status, 400);
    assert.equal((await result.json()).code, "LANGUAGE_NOT_SUPPORTED");
    assert.equal(calls.search.length, 0);
    assert.equal(calls.provider.length, 0);
});

test("enterprise rejects common Banglish search", async (t) => {
    const { calls, chat } = await setup(t);
    const result = await chat("Employee ra ki free breakfast pay?");
    assert.equal(result.status, 400);
    assert.equal((await result.json()).code, "LANGUAGE_NOT_SUPPORTED");
    assert.equal(calls.search.length, 0);
});

test("enterprise accepts English search", async (t) => {
    const { calls, chat } = await setup(t);
    const result = await chat("Do employees get free breakfast?");
    assert.equal(result.status, 200);
    assert.equal(calls.search.length, 1);
});
