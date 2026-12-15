import test from "node:test";
import assert from "node:assert/strict";
import { assertSupportedChatMode, createSecureChatSender } from "../src/features/chat/services/chatMode.js";

test("Enterprise mode remains compatible with the current { message } backend", () => {
  assert.equal(assertSupportedChatMode("enterprise"), true);
});

test("General mode fails closed unless the feature flag is enabled", () => {
  assert.throws(
    () => assertSupportedChatMode("general"),
    (error) => error.status === 503 && error.code === "GENERAL_CHAT_UNAVAILABLE",
  );
});

test("General mode is allowed only when explicitly enabled", () => {
  assert.equal(assertSupportedChatMode("general", true), true);
});

test("unknown chat modes fail closed", () => {
  assert.throws(
    () => assertSupportedChatMode("admin", true),
    (error) => error.status === 503 && error.code === "GENERAL_CHAT_UNAVAILABLE",
  );
});

test("Enterprise request preserves the legacy payload and forwards AbortSignal", async () => {
  const controller = new AbortController();
  let received;
  const sender = createSecureChatSender((...args) => { received = args; return Promise.resolve({ answer: "ok" }); });
  await sender("hello", "enterprise", controller.signal);
  assert.deepEqual(received, ["hello", controller.signal]);
});

test("enabled General mode sends mode and AbortSignal in the supported order", async () => {
  const controller = new AbortController();
  let received;
  const sender = createSecureChatSender((...args) => { received = args; return Promise.resolve({ answer: "ok" }); }, true);
  await sender("hello", "general", controller.signal);
  assert.deepEqual(received, ["hello", "general", controller.signal]);
});
