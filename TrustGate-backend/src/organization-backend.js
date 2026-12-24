import { createPostgresAuthenticator, requireNetworkAccounts, verifyPostgresSchema } from "./postgres-accounts.js";
import { createPostgresAuditLog } from "./postgres-audit.js";
import { createPostgresVault } from "./postgres-vault.js";
import { createPostgresSessionStore } from "./postgres-sessions.js";
import { createPostgresAccessAdmin } from "./postgres-access-admin.js";
import { createPostgresMfa } from "./postgres-mfa.js";
import { createPostgresChatHistory } from "./postgres-chat-history.js";
import { createPostgresKnowledge } from "./postgres-knowledge.js";
import { accountSessionToken } from "./server.js";
import { recordMigration, verifyMigration } from "./database-hardening.js";
import { clientAddress, requestGroup, securityHeaders } from "./api-security.js";
import { createModelActivity } from "./postgres-model-activity.js";
import { retentionPolicy } from "./retention.js";
import { strongPasswordPolicy } from "./password-policy.js";
import { connector, createIndicatorLookup } from "./security-connectors.js";
import { migrateSiem } from "./postgres-siem.js";

export async function organizationBackend(pool, { organization, network, integrated, embed, migrate = false, orchestrator,
  passwordPolicy = strongPasswordPolicy }) {
  await verifyPostgresSchema(pool);
  if (!migrate) await verifyMigration(pool);
  if (network && !migrate) await requireNetworkAccounts(pool, { migrate: false, passwordPolicy });
  const flags = { network, managed: true, organization, migrate, passwordPolicy };
  const retention = retentionPolicy();
  const sessionStore = await createPostgresSessionStore(pool, flags);
  const audit = await createPostgresAuditLog(pool, Date.now, { ...flags, retentionDays: retention.auditDays });
  const vault = await createPostgresVault(pool, flags);
  const knowledge = integrated ? await createPostgresKnowledge(pool, { embed, isolatedSchema: organization !== "default", migrate }) : undefined;
  const history = integrated ? await createPostgresChatHistory(pool, { ...flags, retentionDays: retention.chatDays }) : undefined;
  const accessAdmin = await createPostgresAccessAdmin(pool, flags);
  const mfa = await createPostgresMfa(pool, flags);
  const modelActivity = migrate || orchestrator ? await createModelActivity(pool, { migrate }) : undefined;
  if (migrate && integrated) {
    await pool.query(`
      ALTER TABLE trustgate_incidents DROP CONSTRAINT IF EXISTS trustgate_incidents_type_check;
      ALTER TABLE trustgate_incidents ADD CONSTRAINT trustgate_incidents_type_check
        CHECK (type IN ('PROMPT_BLOCKED','FILE_REJECTED','CHAT_COOLDOWN','THREAT_INDICATOR_MATCH'));
    `);
    await migrateSiem(pool);
  }
  const intelligenceEndpoint = !migrate && connector(process.env, "TRUSTGATE_THREAT_INTEL");
  if (!migrate) connector(process.env, "TRUSTGATE_SIEM");
  if (migrate) await recordMigration(pool);
  return {
    organization, sessionStore, audit, vault, knowledge, history, accessAdmin, mfa, modelActivity, orchestrator,
    indicatorLookup: intelligenceEndpoint ? createIndicatorLookup(intelligenceEndpoint) : undefined,
    authenticate: createPostgresAuthenticator(pool, flags), accountSource: "postgres"
  };
}

export function organizationRequestHandler(directory, handlers, {
  rateLimiter, trustedProxies = new Set(), secureCookies = false, allowedOrigins
} = {}) {
  let active = 0;
  function reject(req, res, status, code, message) {
    req.resume();
    if (allowedOrigins?.includes(req.headers.origin)) {
      res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Expose-Headers", "Retry-After");
    }
    res.writeHead(status, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ code, message }));
  }
  return async (req, res) => {
    securityHeaders(res, secureCookies);
    if (active >= 128) return reject(req, res, 503, "SERVER_BUSY", "Try again shortly.");
    active++;
    try {
      const [path, query] = req.url.split("?", 2);
      const group = requestGroup(req.method, path);
      if (group && rateLimiter) {
        let allowed;
        try { allowed = await rateLimiter({ group: "edge", client: clientAddress(req, trustedProxies) }); }
        catch { return reject(req, res, 503, "RATE_LIMIT_UNAVAILABLE", "Request verification is temporarily unavailable."); }
        if (!allowed) {
          res.setHeader("Retry-After", "60");
          return reject(req, res, 429, "RATE_LIMITED", "Too many requests. Try again shortly.");
        }
      }
      const token = group ? accountSessionToken(req) : undefined;
      const requested = !token && req.method === "POST" && path === "/api/auth/login"
        ? new URLSearchParams(query).get("organization") : null;
      const tenant = requested ?? await directory.resolve(token);
      const handler = handlers.get(tenant);
      if (!handler) {
        return reject(req, res, 401, "INVALID_CREDENTIALS", "Sign-in failed.");
      }
      return await handler(req, res);
    } catch {
      if (res.headersSent) return res.end();
      return reject(req, res, 503, "SESSION_STORE_UNAVAILABLE", "Sessions are temporarily unavailable.");
    } finally {
      active--;
    }
  };
}
