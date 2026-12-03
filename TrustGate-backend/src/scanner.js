import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createScannerQueue } from "./scanner-queue.js";

const script = fileURLToPath(new URL("../../security-engine/scan_cli.py", import.meta.url));
const MAX_OUTPUT = 64 * 1024;

function scannerTimeout() {
  const defaultValue = process.env.MODEL_API_BASE_URL ? 15000 : 3500;
  const configured = process.env.TRUSTGATE_SCANNER_TIMEOUT_MS;
  if (configured === undefined) return defaultValue;
  if (!/^\d+$/.test(configured)) throw new Error("Invalid TRUSTGATE_SCANNER_TIMEOUT_MS.");
  const timeout = Number(configured);
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120000) {
    throw new Error("Invalid TRUSTGATE_SCANNER_TIMEOUT_MS.");
  }
  return timeout;
}

function validModelAnalysis(value, promptLength) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (value.status === "REVIEW_REQUIRED") {
    return typeof value.error_code === "string" && /^[A-Z0-9_]{1,48}$/.test(value.error_code);
  }
  if (value.status !== "AVAILABLE" ||
      !["ALLOW", "BLOCK"].includes(value.overall_status) ||
      !Number.isFinite(value.max_threat_score) ||
      value.max_threat_score < 0 || value.max_threat_score > 1 ||
      !["orchestrator", "individual_fallback"].includes(value.integration_mode) ||
      !Array.isArray(value.details) || value.details.length !== 5) return false;
  return value.details.every((detail) => {
    if (!detail || typeof detail !== "object" ||
        typeof detail.model !== "string" || !detail.model ||
        typeof detail.is_malicious !== "boolean" ||
        !Number.isFinite(detail.score) || detail.score < 0 || detail.score > 1) return false;
    if (detail.spans === undefined) return true;
    return Array.isArray(detail.spans) && detail.spans.every((span) =>
      span && Number.isInteger(span.start) && Number.isInteger(span.end) &&
      span.start >= 0 && span.start < span.end && span.end <= promptLength &&
      typeof span.type === "string" && span.type.length > 0 &&
      (span.source === undefined || typeof span.source === "string"));
  });
}

function runPythonScanner(prompt) {
  return new Promise((resolve, reject) => {
  const timeout = scannerTimeout();
  const python = process.env.TRUSTGATE_PYTHON || (process.platform === "win32" ? "python" : "python3");
  const child = spawn(python, ["-B", script], {
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"]
  });

  let size = 0;
  const chunks = [];
  let failure;
  const timer = setTimeout(() => {
    failure = new Error("Scanner timed out");
    child.kill();
  }, timeout);

  child.on("error", (error) => { failure = error; });
  child.stdin.on("error", (error) => { failure ||= error; });
  child.stdout.on("data", (chunk) => {
    if (failure) return;
    size += chunk.length;
    if (size > MAX_OUTPUT) {
      failure = new Error("Scanner output too large");
      child.kill();
    } else {
      chunks.push(chunk);
    }
  });
  child.once("close", (code) => {
    clearTimeout(timer);
    if (failure || code !== 0) return reject(failure || new Error("Scanner failed"));
    try {
      const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const { decision, risk_level, risk_score, masked_prompt, threats } = result;
      if (!["ALLOW", "WARN", "BLOCK"].includes(decision) ||
          !["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(risk_level) ||
          !Number.isInteger(risk_score) || risk_score < 0 || risk_score > 100 ||
          typeof masked_prompt !== "string" || !Array.isArray(threats) ||
          !threats.every((value) => typeof value === "string") ||
          (result.model_analysis !== undefined &&
            !validModelAnalysis(result.model_analysis, prompt.length)) ||
          (result.local_risk_score !== undefined &&
            (!Number.isInteger(result.local_risk_score) ||
              result.local_risk_score < 0 || result.local_risk_score > 100)) ||
          (result.model_risk_score !== undefined &&
            (!Number.isInteger(result.model_risk_score) ||
              result.model_risk_score < 0 || result.model_risk_score > 100))) {
        throw new Error("Invalid scanner response");
      }
      resolve({
        decision,
        risk_level,
        risk_score,
        masked_prompt,
        threats,
        ...(result.local_risk_score === undefined ? {} : { local_risk_score: result.local_risk_score }),
        ...(result.model_risk_score === undefined ? {} : { model_risk_score: result.model_risk_score }),
        ...(result.model_analysis === undefined ? {} : { model_analysis: result.model_analysis })
      });
    } catch (error) {
      reject(error);
    }
  });
  child.stdin.end(JSON.stringify({ prompt }), "utf8");
  });
}

export const scanPrompt = createScannerQueue(runPythonScanner);
