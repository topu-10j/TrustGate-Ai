import { AxiosError } from "axios";
import test from "node:test";
import assert from "node:assert/strict";
import {
  API_BASE_URL,
  client,
  ApiError,
  createAdminUser,
  createWorkspaceMember,
  resetWorkspaceMemberPassword,
  updateIncident,
  updateAccountScopes,
  updateWorkspace,
  getChatHistoryPage,
  sendChat,
} from "../src/services/api.js";

test("API_BASE_URL defaults to 127.0.0.1:3000 without throwing outside Vite", () => {
  assert.equal(API_BASE_URL, "http://127.0.0.1:3000");
});

test("account writes forward four characters and surface a backend policy error", async () => {
  const adapter = client.defaults.adapter;
  try {
    client.defaults.adapter = async config => {
      assert.equal(JSON.parse(config.data).password, "d3mo");
      return { status: 200, data: { user: {} } };
    };
    await createAdminUser({ email: "a@example.invalid", role: "employee", password: "d3mo" });
    await createWorkspaceMember("default", { email: "a@example.invalid", role: "employee", password: "d3mo" });
    await resetWorkspaceMemberPassword("default", "a@example.invalid", 1, "d3mo");
    client.defaults.adapter = async () => {
      throw new AxiosError("Policy", "ERR_BAD_REQUEST", null, null, {
        status: 400, data: { code: "INVALID_PASSWORD", message: "Password must be at least 16 characters." }
      });
    };
    await assert.rejects(() => resetWorkspaceMemberPassword("default", "a@example.invalid", 1, "d3mo"),
      error => error.status === 400 && error.code === "INVALID_PASSWORD" && /16 characters/.test(error.message));
  } finally {
    client.defaults.adapter = adapter;
  }
});

test("versioned writes reject missing or negative version numbers client-side", () => {
  assert.throws(
    () => updateWorkspace("default", "Updated", -1),
    (err) => err instanceof ApiError && /version/.test(err.message),
  );
  assert.throws(
    () => updateAccountScopes("a@example.invalid", undefined, []),
    (err) => err instanceof ApiError && /version/.test(err.message),
  );
});

test("incident status validation rejects invalid states and chat history rejects invalid cursors", async () => {
  assert.throws(
    () => updateIncident("1", "closed"),
    (err) => err instanceof ApiError && /acknowledged or resolved/.test(err.message),
  );
  await assert.rejects(
    () => getChatHistoryPage("enterprise", { limit: 25, cursor: "bad cursor!" }),
    (err) => err instanceof ApiError && /cursor/.test(err.message),
  );
});

test("General Chat rejects blank and citation-bearing answers", async () => {
  const adapter = client.defaults.adapter;
  try {
    const source = { id: "fixture", title: "Fixture" };
    for (const data of [
      { answer: " ", source: null, sources: [] },
      { answer: "Unexpected citation", source, sources: [] },
      { answer: "Unexpected citation", source: null, sources: [source] }
    ]) {
      client.defaults.adapter = async () => ({ status: 200, data });
      await assert.rejects(sendChat("Synthetic question", "general"), ApiError);
    }
  } finally {
    client.defaults.adapter = adapter;
  }
});
