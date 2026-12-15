/**
 * Security rendering & contract risk-band helpers (Task 26 & Contract §15).
 * Treats all server, user, and model strings as untrusted.
 */

const ALLOWED_URL_PROTOCOLS = new Set(["http:", "https:"]);

export function isSafeHttpUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  // Reject control characters or whitespace-smuggled protocols like "java\nscript:"
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return ALLOWED_URL_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

export function safeText(value, fallback = "—") {
  if (value === null || value === undefined) return fallback;
  const text = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  return text.length ? text : fallback;
}

/**
 * Contract §15 Risk Bands:
 * 0-24 LOW (ALLOW), 25-49 MEDIUM (WARN), 50-74 HIGH (BLOCK), 75-100 CRITICAL (BLOCK).
 */
export function riskBandFromScore(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return { risk_level: "UNKNOWN", decision: "UNKNOWN" };
  if (n >= 75) return { risk_level: "CRITICAL", decision: "BLOCK" };
  if (n >= 50) return { risk_level: "HIGH", decision: "BLOCK" };
  if (n >= 25) return { risk_level: "MEDIUM", decision: "WARN" };
  return { risk_level: "LOW", decision: "ALLOW" };
}
