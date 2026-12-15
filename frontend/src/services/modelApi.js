/**
 * Browser-side model integration is intentionally routed through the authenticated
 * backend API. Individual model workers are private server-to-server services.
 * Behavioral counters are derived by the backend, never supplied by the browser.
 */
import { getSecurityModels, getSecurityModelsHealth, scanPrompt } from "./api.js";
import { buildFiveModelStatuses } from "../utils/modelStatus.js";

export async function getFiveModelStatuses(signal) {
  const [configuration, health] = await Promise.all([
    getSecurityModels(signal),
    getSecurityModelsHealth(signal),
  ]);
  return buildFiveModelStatuses(configuration, health);
}

// The only browser-accessible manual text inspection is the backend orchestrator.
export async function analyzePhishing(text, _stage = "input", signal) {
  const prompt = String(text || "").trim();
  if (!prompt || prompt.length > 1000) throw new Error("Enter text between 1 and 1,000 characters.");
  return scanPrompt(prompt, signal);
}

// Behavioral model inputs are server-generated from trusted activity counters.
export async function analyzeBehavioral() {
  throw new Error("Behavioral analysis is generated from server-side activity counters. Manual browser-supplied counters are not accepted.");
}

export function selectOrchestratedMaxScore() {
  // Combined risk is a backend decision object, not a browser-side score calculation.
  return null;
}
