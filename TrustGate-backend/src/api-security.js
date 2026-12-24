import { createHash, createHmac } from "node:crypto";
import { isIP } from "node:net";

export const httpOptions = { requestTimeout: 15_000, headersTimeout: 10_000, keepAliveTimeout: 5000, maxHeaderSize: 8192, connectionsCheckingInterval: 1000 };

function address(value) {
  if (typeof value !== "string" || !isIP(value) || value.includes("%")) return null;
  if (isIP(value) === 4) return value;
  const canonical = new URL(`http://[${value}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([a-f\d]+):([a-f\d]+)$/.exec(canonical);
  if (!mapped) return canonical;
  return mapped.slice(1).flatMap(hex => {
    const word = parseInt(hex, 16);
    return [word >> 8, word & 255];
  }).join(".");
}

export function trustedProxyAddresses(value = "") {
  const proxies = value.split(",").map(item => item.trim()).filter(Boolean);
  if (proxies.some(proxy => !address(proxy))) throw new Error("TRUSTGATE_TRUSTED_PROXIES must contain IP addresses.");
  return new Set(proxies.map(address));
}

export function clientAddress(req, trusted) {
  const peer = address(req.socket?.remoteAddress) ?? "unknown";
  if (!trusted.has(peer)) return peer;
  const value = req.headers["x-forwarded-for"];
  if (typeof value !== "string" || value.length > 1024) return peer;
  const chain = value.split(",").map(item => address(item.trim()));
  if (chain.length > 16 || chain.some(item => !item)) return peer;
  return chain.reverse().find(item => !trusted.has(item)) ?? peer;
}

export function securityHeaders(res, secure = false) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Vary", "Origin");
  if (secure) res.setHeader("Strict-Transport-Security", "max-age=31536000");
}

export function requestGroup(method, path) {
  if (method === "OPTIONS" || path === "/health") return null;
  if (method === "POST" && path === "/api/auth/login") return "login";
  if (path.startsWith("/api/auth/mfa/") || path === "/api/auth/organization") return "mfa";
  if (path.startsWith("/api/chat")) return "chat";
  if (path === "/api/security/scan") return "scan";
  if (method === "POST" && path === "/api/vault/documents") return "upload";
  if (path.startsWith("/api/admin/") || path.startsWith("/api/vault/") || path.startsWith("/api/workspaces") ||
      path.startsWith("/api/security/incidents") || path === "/api/security/indicators/check" || path === "/api/audit") return "admin";
  return "api";
}

// Per-minute limits in client, account and organization order.
const budgets = {
  edge: [240], login: [30, 8, 240], mfa: [25, 10, 240], chat: [60, 30, 480],
  scan: [40, 20, 360], upload: [12, 6, 90], admin: [90, 60, 480], api: [120, 90, 900]
};

export async function createPostgresRateLimiter(pool, { migrate = false, key, required = false } = {}) {
  if ((required || key !== undefined) && (typeof key !== "string" || key.length < 32)) {
    throw Object.assign(new Error("Set TRUSTGATE_RATE_LIMIT_KEY to a shared secret of at least 32 characters."), { code: "RATE_LIMIT_KEY_REQUIRED" });
  }
  if (migrate) await pool.query(`
    CREATE TABLE IF NOT EXISTS public.trustgate_rate_limits (
      bucket CHAR(64) NOT NULL,
      window_id BIGINT NOT NULL,
      attempts INTEGER NOT NULL CHECK (attempts > 0),
      PRIMARY KEY (bucket, window_id)
    );
    CREATE INDEX IF NOT EXISTS trustgate_rate_limits_window_idx ON public.trustgate_rate_limits (window_id);
  `);
  else await pool.query("SELECT bucket FROM public.trustgate_rate_limits LIMIT 0");
  let cleanupAt = 0;
  function digest(parts) {
    const hash = key ? createHmac("sha256", key) : createHash("sha256");
    return hash.update(JSON.stringify(parts)).digest("hex");
  }
  return async ({ group, client, account, organization = "default" }) => {
    const [clientMax, accountMax, tenantMax] = budgets[group];
    const entries = [];
    if (client) entries.push([digest([group, "client", client]), clientMax]);
    if (account) entries.push([digest([group, "account", organization, account]), accountMax]);
    else if (tenantMax) entries.push([digest([group, "tenant", organization]), tenantMax]);
    if (Date.now() >= cleanupAt) {
      cleanupAt = Date.now() + 60_000;
      await pool.query("DELETE FROM public.trustgate_rate_limits WHERE window_id < floor(extract(epoch FROM clock_timestamp()) / 60)::bigint - 1");
    }
    const { rowCount } = await pool.query(`
      WITH tick AS (SELECT floor(extract(epoch FROM clock_timestamp()) / 60)::bigint AS id),
      bounds AS (SELECT bucket, max_count FROM unnest($1::text[], $2::int[]) AS b(bucket, max_count))
      INSERT INTO public.trustgate_rate_limits AS limits (bucket, window_id, attempts)
      SELECT bucket, tick.id, 1 FROM bounds CROSS JOIN tick ORDER BY bucket
      ON CONFLICT (bucket, window_id) DO UPDATE SET attempts = limits.attempts + 1
      WHERE limits.attempts < (SELECT max_count FROM bounds WHERE bucket = EXCLUDED.bucket::text)
      RETURNING 1
    `, [entries.map(([bucket]) => bucket), entries.map(([, limit]) => limit)]);
    return rowCount === entries.length;
  };
}
