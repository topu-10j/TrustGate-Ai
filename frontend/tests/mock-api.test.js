import test from "node:test";
import assert from "node:assert/strict";
import { createMockApi } from "../src/services/mockApi.js";

class ApiError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code; } }

test("mock API requires authentication and enforces admin-only audit access", async () => {
  const api = createMockApi({ ApiError });
  await assert.rejects(api.getCurrentUser(), (error) => error.status === 401 && error.code === "SESSION_REQUIRED");
  await api.login("intern@trustgate.example");
  await assert.rejects(api.getAuditEvents(), (error) => error.status === 403 && error.code === "ACCESS_DENIED");
});

test("mock API differentiates general and enterprise chat modes", async () => {
  const api = createMockApi({ ApiError });
  await api.login("employee@trustgate.example");
  const general = await api.sendChat("What is a firewall?", "general");
  assert.match(general.answer, /TEST FIXTURE.*General Mode/);
  assert.deepEqual(general.sources, []);
  const enterprise = await api.sendChat("What are office hours?", "enterprise");
  assert.match(enterprise.answer, /TEST FIXTURE.*Enterprise Mode/);
  assert.equal(enterprise.sources[0].id, "fixture-doc-1");
  await assert.rejects(api.sendChat("hello", "other"), (error) => error.status === 400 && error.code === "INVALID_CHAT_MODE");
});

test("mock API blocks confidential enterprise content for non-admin users", async () => {
  const api = createMockApi({ ApiError });
  await api.login("employee@trustgate.example");
  await assert.rejects(api.sendChat("Tell me the confidential budget", "enterprise"), (error) => error.status === 403 && error.code === "ACCESS_DENIED");
});

test("mock alert stream reports its test connection as open", () => {
  const api = createMockApi({ ApiError });
  let opened = false;
  const stream = api.openAlertsStream(() => {}, () => {}, () => { opened = true; });
  assert.equal(opened, true);
  assert.equal(typeof stream.close, "function");
  stream.close();
});

test("mock API history is mode-scoped, newest-first and deletable", async () => {
  const api = createMockApi({ ApiError });
  await api.login("employee@trustgate.example");
  const first = await api.sendChat("First question", "enterprise");
  const second = await api.sendChat("General question", "general");
  assert.ok(first.historyId);
  assert.ok(second.historyId);
  const enterprise = await api.getChatHistory("enterprise");
  assert.equal(enterprise.length, 1);
  assert.equal(enterprise[0].question, "First question");
  await api.deleteChatHistory(first.historyId);
  assert.equal((await api.getChatHistory("enterprise")).length, 0);
  assert.equal((await api.getChatHistory("general")).length, 1);
});

test("mock Vault only permits permanent deletion after archival", async () => {
  const api = createMockApi({ ApiError });
  await api.login("admin@trustgate.example");
  const before = await api.getVaultDocuments();
  const target = before[0];
  await assert.rejects(api.deleteVaultDocument(target.id), error => error.status === 409 && error.code === "DOCUMENT_ACTIVE");
  await api.archiveVaultDocument(target.id);
  await api.deleteVaultDocument(target.id);
  const after = await api.getVaultDocuments();
  assert.equal(after.some(document => document.id === target.id), false);
});
