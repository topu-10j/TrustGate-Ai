export function retryAfterDelay(value, now = Date.now()) {
  if (typeof value !== "string" || !value.trim()) return 0;
  const header = value.trim();
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
  return Number.isFinite(delay) ? Math.max(0, delay) : 0;
}

function retryAfterMessage(failure) {
  return failure?.retryAfter ? ` Retry-After: ${failure.retryAfter}.` : "";
}

export function classifyChatFailure(failure = {}) {
  const { status, code, message } = failure;
  if (status === 401) return { kind: "session-expired" };
  if (status === 403 && code === "ACCESS_DENIED") return { kind: "denied", message: message || "You do not have permission to access that information." };
  if (status === 403 && code === "PROMPT_BLOCKED") return { kind: "blocked", message: message || "This prompt was blocked by TrustGate security policy.", code };
  if (code === "MODEL_BLOCKED" && (status === 403 || status === 502)) return { kind: "blocked", message: message || "Security inspection blocked this content.", code };
  if (status === 502 && code === "ANSWER_BLOCKED") return { kind: "blocked", message: message || "The generated answer was blocked by the security scanner.", code };
  if (status === 409 && code === "MODEL_REVIEW_REQUIRED") return { kind: "inspection-review", message: message || "Mandatory model inspection requires review. No generated answer was released.", code };
  if (status === 503 && code === "MODEL_INSPECTION_UNAVAILABLE") return { kind: "inspection-unavailable", message: message || "Mandatory model inspection is unavailable. The request was not treated as safe and no generated answer was released.", code };
  if (status === 429) {
    const fallback = code === "CHAT_COOLDOWN" ? "Chat is temporarily paused due to a security cooldown." : code === "CHAT_BUSY" ? "The organization has reached its concurrent chat limit." : "Too many requests were sent.";
    return { kind: "cooldown", message: `${message || fallback}${retryAfterMessage(failure)}` };
  }
  if (status === 503 && code === "GENERAL_CHAT_UNAVAILABLE") return { kind: "unavailable", message: "General Chat is currently unavailable. Check that the backend has a configured Gemini or OpenAI provider, or switch to Enterprise Mode." };
  if (status === 400 && code === "LANGUAGE_NOT_SUPPORTED") return { kind: "configuration", message: "Enterprise document search currently supports English questions only." };
  if (status === 400 && ["INVALID_CHAT_MODE", "INVALID_REQUEST", "INVALID_MESSAGE"].includes(code)) return { kind: "configuration", message: message || "The chat request is not valid. Check the selected mode and 500-character limit." };
  if (status === 502 && code === "ANSWER_UNAVAILABLE") return { kind: "retryable", message: message || "The configured answer provider is temporarily unavailable." };
  if (status === 503 && code === "SCANNER_UNAVAILABLE") return { kind: "unavailable", message: "The security scanner is temporarily unavailable. No answer was released; please retry later." };
  return { kind: "retryable", message: message || "Message could not be sent. Please try again." };
}
