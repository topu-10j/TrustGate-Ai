import test from "node:test";
import assert from "node:assert/strict";
import { isSafeHttpUrl, safeText, riskBandFromScore } from "../src/utils/sanitize.js";
import { csvCell, printable } from "../src/utils/exportUtils.js";

test("URL allowlist rejects script/data schemes and control-character smuggling", () => {
  assert.equal(isSafeHttpUrl("https://example.com/path"), true);
  assert.equal(isSafeHttpUrl("http://example.com"), true);
  assert.equal(isSafeHttpUrl("javascript:alert(1)"), false);
  assert.equal(isSafeHttpUrl("data:text/html,<script>alert(1)</script>"), false);
  assert.equal(isSafeHttpUrl("java\nscript:alert(1)"), false);
  assert.equal(isSafeHttpUrl("https://exa\u0000mple.com"), false);
});

test("safeText strips control characters without interpreting HTML", () => {
  assert.equal(safeText("<img src=x onerror=alert(1)>"), "<img src=x onerror=alert(1)>");
  assert.equal(safeText("safe\u0000text"), "safetext");
  assert.equal(safeText(null, "fallback"), "fallback");
});

test("CSV and printable helpers neutralize formula and HTML payloads", () => {
  assert.match(csvCell(" =HYPERLINK(\"https://bad\")"), /^"'/);
  assert.equal(printable("<script>alert(1)</script>"), "&lt;script&gt;alert(1)&lt;/script&gt;");
  assert.equal(printable("' onload=alert(1)"), "&#39; onload=alert(1)");
});

test("risk bands follow the shared contract thresholds", () => {
  assert.deepEqual(riskBandFromScore(24), { risk_level: "LOW", decision: "ALLOW" });
  assert.deepEqual(riskBandFromScore(25), { risk_level: "MEDIUM", decision: "WARN" });
  assert.deepEqual(riskBandFromScore(50), { risk_level: "HIGH", decision: "BLOCK" });
  assert.deepEqual(riskBandFromScore(75), { risk_level: "CRITICAL", decision: "BLOCK" });
});
