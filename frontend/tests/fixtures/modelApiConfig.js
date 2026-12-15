const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Resolve explicitly configured loopback-only model endpoints in development. */
export function resolveDevModelEndpoint(isDev, rawValue) {
  if (!isDev || typeof rawValue !== "string") return "";
  const value = rawValue.trim();
  if (!value || value.length > 2048) return "";

  try {
    const parsed = new URL(value);
    if (!new Set(["http:", "https:"]).has(parsed.protocol)) return "";
    if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return "";
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return "";
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return "";
  }
}
