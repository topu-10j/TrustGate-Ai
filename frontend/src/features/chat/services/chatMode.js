/** The backend accepts { message, mode }; missing mode remains Enterprise-compatible. */
export function assertSupportedChatMode(mode, generalEnabled = false) {
  if (mode === "enterprise") return true;
  if (mode === "general" && generalEnabled) return true;
  const error = new Error("General Chat is disabled by configuration or the backend is unavailable.");
  error.status = 503;
  error.code = "GENERAL_CHAT_UNAVAILABLE";
  throw error;
}

/** Injects transport and feature state so request shape and signal are testable. */
export function createSecureChatSender(sendChat, generalEnabled = false) {
  return (message, mode, signal) => {
    assertSupportedChatMode(mode, generalEnabled);
    // Preserve legacy Enterprise payload compatibility; General sends the explicit mode.
    if (mode === "enterprise") return sendChat(message, signal);
    return sendChat(message, mode, signal);
  };
}
