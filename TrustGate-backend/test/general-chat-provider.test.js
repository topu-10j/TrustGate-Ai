import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { configuredGeneralChatProvider } from "../src/general-chat-provider.js";

const openai = {
  TRUSTGATE_GENERAL_CHAT_PROVIDER: "openai",
  TRUSTGATE_GENERAL_CHAT_MODEL: "gpt-fixture",
  TRUSTGATE_GENERAL_CHAT_API_KEY: "synthetic-key"
};

test("dedicated General Chat configuration validates mode, selector, model and credential source", () => {
  const configured = env => configuredGeneralChatProvider(env, { integrated: true });
  assert.equal(configured({}), undefined);
  assert.throws(() => configuredGeneralChatProvider(openai), /integrated mode/);
  assert.throws(() => configuredGeneralChatProvider(openai, { integrated: true, legacyProvider: true }), /CLI flags/);
  assert.throws(() => configured({ ...openai, TRUSTGATE_GENERAL_CHAT_PROVIDER: "custom" }), /must be gemini or openai/);
  assert.throws(() => configured({ ...openai, TRUSTGATE_GENERAL_CHAT_MODEL: "https://example.invalid" }), /Invalid OpenAI model/);
  assert.throws(() => configured({ ...openai, TRUSTGATE_GENERAL_CHAT_API_KEY: "" }), /exactly one/);
  assert.throws(() => configured({ ...openai, TRUSTGATE_GENERAL_CHAT_API_KEY_FILE: "key" }), /exactly one/);
});

test("file credential is server-side and the selected provider receives a stateless request", async t => {
  const folder = await mkdtemp(join(tmpdir(), "trustgate-provider-test-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const keyFile = join(folder, "key");
  await writeFile(keyFile, "synthetic-file-key\r\n");
  const provider = configuredGeneralChatProvider({
    TRUSTGATE_GENERAL_CHAT_PROVIDER: "gemini", TRUSTGATE_GENERAL_CHAT_API_KEY_FILE: keyFile
  }, {
    integrated: true,
    async fetchImpl(url, options) {
      assert.equal(new URL(url).hostname, "generativelanguage.googleapis.com");
      assert.equal(options.headers["x-goog-api-key"], "synthetic-file-key");
      assert.equal(options.redirect, "error");
      const payload = JSON.parse(options.body);
      assert.equal(payload.store, false);
      assert.deepEqual(JSON.parse(payload.input), { question: "A synthetic question" });
      return Response.json({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: "An answer." }] }] });
    }
  });
  assert.equal(await provider({ question: "A synthetic question", sources: [{ id: "private" }] }), "An answer.");
});

test("oversized, non-JSON, and error bodies fail without leaking provider content", async () => {
  for (const response of [
    () => Response.json({ detail: "sensitive fixture".repeat(10000) }),
    () => new Response("sensitive fixture"),
    () => Response.json({ detail: "sensitive fixture" }, { status: 429 })
  ]) {
    const provider = configuredGeneralChatProvider(openai, { integrated: true, fetchImpl: async () => response() });
    await assert.rejects(provider({ question: "Synthetic" }), /^Error: OpenAI did not return an answer\.$/);
  }
});
