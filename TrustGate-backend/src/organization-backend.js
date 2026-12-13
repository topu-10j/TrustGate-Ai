import { createPostgresAuthenticator, requireNetworkAccounts, verifyPostgresSchema } from "./postgres-accounts.js";
import { createPostgresAuditLog } from "./postgres-audit.js";
import { createPostgresVault } from "./postgres-vault.js";
import { createPostgresSessionStore } from "./postgres-sessions.js";
import { createPostgresAccessAdmin } from "./postgres-access-admin.js";
import { createPostgresMfa } from "./postgres-mfa.js";
import { createPostgresChatHistory } from "./postgres-chat-history.js";
import { createPostgresKnowledge } from "./postgres-knowledge.js";
import { accountSessionToken } from "./server.js";

export async function organizationBackend(pool, { organization, network, integrated, embed }) {
  await verifyPostgresSchema(pool);
  if (network) await requireNetworkAccounts(pool);
  const flags = { network, managed: true, organization };
  const sessionStore = await createPostgresSessionStore(pool, flags);
  const audit = await createPostgresAuditLog(pool);
  const vault = await createPostgresVault(pool);
  const knowledge = integrated ? await createPostgresKnowledge(pool, { embed, isolatedSchema: organization !== "default" }) : undefined;
  const history = integrated ? await createPostgresChatHistory(pool) : undefined;
  const accessAdmin = await createPostgresAccessAdmin(pool);
  const mfa = await createPostgresMfa(pool, { organization });
  return {
    organization, sessionStore, audit, vault, knowledge, history, accessAdmin, mfa,
    authenticate: createPostgresAuthenticator(pool, flags), accountSource: "postgres"
  };
}

export function organizationRequestHandler(directory, handlers) {
  return async (req, res) => {
    try {
      const token = accountSessionToken(req);
      const [path, query] = req.url.split("?", 2);
      const requested = !token && req.method === "POST" && path === "/api/auth/login"
        ? new URLSearchParams(query).get("organization") : null;
      const tenant = requested ?? await directory.resolve(token);
      const handler = handlers.get(tenant);
      if (!handler) {
        res.writeHead(401, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        return res.end(JSON.stringify({ code: "INVALID_CREDENTIALS", message: "Sign-in failed." }));
      }
      return await handler(req, res);
    } catch {
      if (res.headersSent) return res.end();
      res.writeHead(503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify({ code: "SESSION_STORE_UNAVAILABLE", message: "Sessions are temporarily unavailable." }));
    }
  };
}
