import test from "node:test";
import assert from "node:assert/strict";
import { classifyChatFailure, retryAfterDelay } from "../src/features/chat/services/chatErrors.js";

test("input prompt blocks are rendered as security blocks", () => {
  assert.equal(classifyChatFailure({ status: 403, code: "PROMPT_BLOCKED" }).kind, "blocked");
});

test("blocked generated answers are rendered as security blocks", () => {
  assert.equal(classifyChatFailure({ status: 502, code: "ANSWER_BLOCKED" }).kind, "blocked");
});

test("cooldown is distinct from a retryable provider failure", () => {
  assert.equal(classifyChatFailure({ status: 429, code: "CHAT_COOLDOWN" }).kind, "cooldown");
});

test("General Chat provider unavailability gives a provider-specific message", () => {
  const result = classifyChatFailure({ status: 503, code: "GENERAL_CHAT_UNAVAILABLE" });
  assert.equal(result.kind, "unavailable");
  assert.match(result.message, /Gemini or OpenAI provider/);
});

test("scanner outages fail closed with a clear no-answer message", () => {
  const result = classifyChatFailure({ status: 503, code: "SCANNER_UNAVAILABLE" });
  assert.equal(result.kind, "unavailable");
  assert.match(result.message, /No answer was released/);
});

test("unknown chat failures remain retryable", () => {
  assert.equal(classifyChatFailure({ status: 502, message: "Provider failed" }).kind, "retryable");
});

test("429 errors preserve the actual Retry-After header value", async () => {
  const { classifyChatFailure } = await import("../src/features/chat/services/chatErrors.js");
  const result = classifyChatFailure({ status: 429, code: "RATE_LIMITED", retryAfter: "17" });
  assert.equal(result.kind, "cooldown");
  assert.match(result.message, /Retry-After: 17/);
});

test("Enterprise language restriction and provider failures are distinguished", async () => {
  const { classifyChatFailure } = await import("../src/features/chat/services/chatErrors.js");
  assert.match(classifyChatFailure({ status: 400, code: "LANGUAGE_NOT_SUPPORTED" }).message, /English/);
  assert.match(classifyChatFailure({ status: 502, code: "ANSWER_UNAVAILABLE" }).message, /provider/);
});


test("mandatory model review is a non-answer review state", () => {
  const result = classifyChatFailure({ status: 409, code: "MODEL_REVIEW_REQUIRED" });
  assert.equal(result.kind, "inspection-review");
  assert.match(result.message, /No generated answer was released/);
});

test("mandatory model outage is fail-closed and not a SAFE result", () => {
  const result = classifyChatFailure({ status: 503, code: "MODEL_INSPECTION_UNAVAILABLE" });
  assert.equal(result.kind, "inspection-unavailable");
  assert.match(result.message, /not treated as safe/);
});

test("orchestrator MODEL_BLOCKED errors classify as blocked for 403 and 502", () => {
  assert.equal(classifyChatFailure({ status: 403, code: "MODEL_BLOCKED" }).kind, "blocked");
  assert.equal(classifyChatFailure({ status: 502, code: "MODEL_BLOCKED" }).kind, "blocked");
});

test("Retry-After accepts delay-seconds and HTTP dates, including expired and invalid values", () => {
  const now = Date.UTC(2026, 11, 15);
  assert.equal(retryAfterDelay("12", now), 12000);
  assert.equal(retryAfterDelay(new Date(now + 5000).toUTCString(), now), 5000);
  assert.equal(retryAfterDelay(new Date(now - 5000).toUTCString(), now), 0);
  assert.equal(retryAfterDelay("invalid", now), 0);
  assert.equal(retryAfterDelay(null, now), 0);
});
