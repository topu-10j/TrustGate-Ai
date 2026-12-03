import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "../src/server.js";
import { createGeminiGeneralProvider } from "../src/gemini-answer.js";
import { createOpenAIProviders } from "../src/openai-answer.js";
import { listenForFetch } from "../test-support/http-server.js";

async function setup(t, options = {}) {
  const calls = [], audit = [], incidents = [];
  let searches = 0, strikes = 0;
  const server = createServer({
    accountSource: "postgres",
    authenticate: async email => ({ email, role: email.split("@")[0] }),
    audit: { async record(event) { audit.push(event); } },
    knowledge: {
      async search(question) {
        searches++;
        return question.includes("Orientation") ? [{ id: "fixture", title: "Handbook", body: "Orientation is Tuesday." }] : [];
      },
      async isChatPaused() { return strikes >= 2; },
      async recordPromptBlock(event) { strikes++; incidents.push(event); },
      async recordIncident(event) { incidents.push(event); }
    },
    scanPrompt: async text => ({
      decision: text.includes("BLOCK_FIXTURE") ? "BLOCK" : text.includes("WARN_FIXTURE") || text.includes("demo@example.com") ? "WARN" : "ALLOW",
      threats: text.includes("WARN_FIXTURE") ? ["PROMPT_INJECTION"] : text.includes("demo@example.com") ? ["EMAIL"] : [],
      masked_prompt: text.replaceAll("demo@example.com", "[MASKED_EMAIL]")
    }),
    generateGeneral: async input => { calls.push(input); return "Python is a programming language."; },
    ...options
  });
  const base = await listenForFetch(t, server);
  function post(path, body, cookie) {
    return fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  }
  async function login(role = "intern") {
    const r = await post("/api/auth/login", { email: role + "@example.org", password: "test-only" });
    assert.equal(r.status, 200);
    const cookie = r.headers.get("set-cookie").split(";")[0];
    return body => post("/api/chat", body, cookie);
  }
  return { login, post, calls, audit, incidents, searches: () => searches };
}
const general = message => ({ message, mode: "general" });

test("general chat requires authentication and validates mode and extra fields", async t => {
  const api = await setup(t);
  assert.equal((await api.post("/api/chat", general("Hello"))).status, 401);
  const chat = await api.login();
  for (const body of [{message:"Hi",mode:"other"},{message:"Hi",mode:null},{message:"Hi",mode:"general",role:"admin"}]) {
    assert.equal((await chat(body)).status, 400);
  }
  assert.equal(api.calls.length, 0);
});

test("all roles use general chat without document retrieval or citations", async t => {
  const api = await setup(t);
  for (const role of ["intern", "employee", "admin"]) {
    const chat = await api.login(role);
    const r = await chat(general("What is Python?"));
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { answer: "Python is a programming language.", source: null, sources: [] });
  }
  assert.equal(api.searches(), 0);
  assert.deepEqual(api.calls, Array(3).fill({ question: "What is Python?" }));
});

test("general chat sends masked input only and cannot reuse enterprise context", async t => {
  const api = await setup(t);
  const chat = await api.login();
  const enterprise = await chat({ message: "Orientation details" });
  assert.equal(enterprise.status, 200);
  assert.equal((await enterprise.json()).source.id, "fixture");
  const result = await chat(general("Tell me more for demo@example.com"));
  assert.equal(result.status, 200);
  assert.deepEqual(api.calls, [{ question: "Tell me more for [MASKED_EMAIL]" }]);
  assert.equal(api.searches(), 1);
  assert.equal((await result.json()).warnings[0].stage, "input");
  assert.doesNotMatch(JSON.stringify(api.audit), /demo@example.com|Orientation/);
});

test("missing and explicit enterprise mode keep existing source and role checks", async t => {
  const api = await setup(t);
  const chat = await api.login();
  for (const body of [{message:"Orientation"},{message:"Orientation",mode:"enterprise"}]) {
    const r = await chat(body);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).source.id, "fixture");
  }
  assert.equal((await chat({message:"What is the confidential budget?"})).status, 403);
  assert.equal(api.calls.length, 0);
});

test("instruction warnings and blocks stop general provider; cooldown is shared", async t => {
  const api = await setup(t);
  const chat = await api.login();
  assert.equal((await chat(general("WARN_FIXTURE"))).status, 403);
  for (let i = 0; i < 2; i++) assert.equal((await chat(general("BLOCK_FIXTURE"))).status, 403);
  assert.equal((await chat(general("Hello"))).status, 429);
  assert.equal((await chat({message:"Hello"})).status, 429);
  assert.equal(api.calls.length, 0);
  assert.equal(api.incidents.length, 3);
});

test("general output is masked and warns without returning raw email", async t => {
  const api = await setup(t, { generateGeneral: async () => "Contact demo@example.com" });
  const chat = await api.login();
  const r = await chat(general("Hello"));
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.answer, "Contact [MASKED_EMAIL]");
  assert.equal(body.warnings[0].stage, "output");
});

test("blocked output and oversized output are not released", async t => {
  let value = "BLOCK_FIXTURE";
  const api = await setup(t, { generateGeneral: async () => value });
  const chat = await api.login();
  let r = await chat(general("Hello"));
  assert.equal(r.status, 502);
  assert.equal((await r.json()).code, "ANSWER_BLOCKED");
  value = "x".repeat(951);
  r = await chat(general("Hello"));
  assert.equal(r.status, 502);
  assert.equal((await r.json()).code, "ANSWER_UNAVAILABLE");
});

test("scanner outage fails closed before provider invocation", async t => {
  const api = await setup(t, { scanPrompt: async () => { throw new Error("private fixture"); } });
  const chat = await api.login();
  const r = await chat(general("Hello"));
  assert.equal(r.status, 503);
  assert.equal((await r.json()).code, "SCANNER_UNAVAILABLE");
  assert.equal(api.calls.length, 0);
});

test("output scanner outage and provider errors do not release an answer", async t => {
  let providerFails = false;
  const api = await setup(t, {
    generateGeneral: async () => { if (providerFails) throw new Error("private fixture"); return "UNSCANNED_FIXTURE"; },
    scanPrompt: async text => { if (text === "UNSCANNED_FIXTURE") throw new Error("scanner fixture"); return { decision:"ALLOW", masked_prompt:text, threats:[] }; }
  });
  const chat = await api.login();
  let r = await chat(general("Hello"));
  assert.equal(r.status, 503);
  assert.doesNotMatch(await r.text(), /UNSCANNED_FIXTURE/);
  providerFails = true;
  r = await chat(general("Hello"));
  assert.equal(r.status, 502);
  assert.doesNotMatch(await r.text(), /private fixture/);
});

test("local mode without provider returns unavailable, not a fake answer", async t => {
  const api = await setup(t, { generateGeneral: undefined });
  const chat = await api.login();
  const r = await chat(general("Hello"));
  assert.equal(r.status, 503);
  assert.equal((await r.json()).code, "GENERAL_CHAT_UNAVAILABLE");
});

test("Gemini general adapter sends only the question in a stateless payload", async () => {
  const provider = createGeminiGeneralProvider({ apiKey: "fixture-key", fetchImpl: async (url, opts) => {
    const b = JSON.parse(opts.body);
    assert.deepEqual(JSON.parse(b.input), {question:"Hello"});
    assert.equal(b.store, false);
    assert.equal(Object.hasOwn(b, "previous_interaction_id"), false);
    return Response.json({ status:"completed", steps:[{type:"model_output",content:[{type:"text",text:"Hi"}]}] });
  } });
  assert.equal(await provider({ question:"Hello", sources:["private fixture"] }), "Hi");
});

test("OpenAI general adapter sends only the question in a stateless payload", async () => {
  const { generateGeneral } = createOpenAIProviders({ apiKey:"fixture-key", fetchImpl:async (url, opts) => {
    const b = JSON.parse(opts.body);
    assert.deepEqual(JSON.parse(b.input), {question:"Hello"});
    assert.equal(b.store, false);
    assert.equal(Object.hasOwn(b, "previous_response_id"), false);
    return Response.json({status:"completed", output:[{type:"message",role:"assistant",content:[{type:"output_text",text:"Hi"}]}]});
  } });
  assert.equal(await generateGeneral({question:"Hello", sources:["private fixture"]}), "Hi");
});
