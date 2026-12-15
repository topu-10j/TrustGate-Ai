import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import { PassThrough, Writable } from "node:stream";
import { test } from "node:test";

test("scanner response enforces the risk score, level and decision relationship", async t => {
  let verdict;
  t.mock.method(childProcess, "spawn", () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stdin = new Writable({ write(_chunk, _encoding, done) { done(); } });
    child.kill = () => {};
    child.stdin.once("finish", () => {
      child.stdout.end(JSON.stringify(verdict));
      child.emit("close", 0);
    });
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  const { scanPrompt } = await import("../src/scanner.js");
  const prompt = "Synthetic meeting agenda.";
  const scan = (risk_score, risk_level, decision) => {
    verdict = { risk_score, risk_level, decision, masked_prompt: prompt, threats: [] };
    return scanPrompt(prompt);
  };

  for (const [minimum, maximum, level, decision] of [
    [0, 24, "LOW", "ALLOW"], [25, 49, "MEDIUM", "WARN"],
    [50, 74, "HIGH", "BLOCK"], [75, 100, "CRITICAL", "BLOCK"]
  ]) {
    for (const score of [minimum, maximum]) {
      assert.equal((await scan(score, level, decision)).decision, decision);
    }
  }
  for (const [score, level, decision] of [
    [0, "LOW", "WARN"], [75, "HIGH", "BLOCK"], [100, "LOW", "ALLOW"],
    [-1, "LOW", "ALLOW"], [101, "CRITICAL", "BLOCK"], [1.5, "LOW", "ALLOW"]
  ]) {
    await assert.rejects(scan(score, level, decision), /Invalid scanner response/);
  }
});
