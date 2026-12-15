import test from "node:test";
import assert from "node:assert/strict";
import {
  API_BASE_URL,
  ApiError,
  createAdminUser,
  createWorkspaceMember,
  resetWorkspaceMemberPassword,
  updateIncident,
  updateAccountScopes,
  updateWorkspace,
  getChatHistoryPage,
} from "../src/services/api.js";

test("API_BASE_URL defaults to 127.0.0.1:3000 without throwing outside Vite", () => {
  assert.equal(API_BASE_URL, "http://127.0.0.1:3000");
});

test("workspace member and admin account password creation enforce 16-char OpenAPI minimum", async () => {
  await assert.rejects(
    () => createAdminUser({ email: "a@example.invalid", role: "employee", password: "short" }),
    (err) => err instanceof ApiError && /16 characters/.test(err.message),
  );
  assert.throws(
    () => createWorkspaceMember("default", { email: "a@example.invalid", role: "employee", password: "short" }),
    (err) => err instanceof ApiError && /16 characters/.test(err.message),
  );
  assert.throws(
    () => resetWorkspaceMemberPassword("default", "a@example.invalid", 1, "short"),
    (err) => err instanceof ApiError && /16 characters/.test(err.message),
  );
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
