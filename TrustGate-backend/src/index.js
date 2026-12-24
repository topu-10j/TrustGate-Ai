import { createServer as createHttpServer } from "node:http";
import { createServer } from "./server.js";
import { loadLocalAuthenticator } from "./local-accounts.js";
import { deploymentConfig } from "./deployment.js";
import { createPostgresRateLimiter, httpOptions, trustedProxyAddresses } from "./api-security.js";
import { verifyRuntimePrivileges, withMigrationLock } from "./database-hardening.js";
import { configuredModelOrchestrator } from "./model-orchestrator.js";
import { configuredGeneralChatProvider } from "./general-chat-provider.js";

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT must be a whole number from 1 to 65535.");
  process.exit(1);
}

const loginMode = process.argv.includes("--login");
const postgresMode = process.argv.includes("--postgres");
const geminiMode = process.argv.includes("--gemini");
const migrate = process.argv.includes("--migrate");
const integrated = migrate || process.argv.includes("--integrated");
const openaiMode = process.argv.includes("--openai");
let config;
try { config = deploymentConfig(process.env, postgresMode); }
catch (error) {
  console.error(error.message);
  process.exit(1);
}
const { bindHost, ...options } = config;
try { options.trustedProxies = trustedProxyAddresses(process.env.TRUSTGATE_TRUSTED_PROXIES); }
catch (error) { console.error(error.message); process.exit(1); }
const production = options.secureCookies || process.env.NODE_ENV === "production";
options.hardenedScopes = production || process.env.TRUSTGATE_HARDENED_API === "1";
if ((geminiMode || openaiMode || integrated) && !postgresMode) {
  console.error("This mode requires PostgreSQL-backed login.");
  process.exit(1);
}
if ((loginMode && postgresMode) || (geminiMode && openaiMode)) {
  console.error("Choose one login mode and one answer provider.");
  process.exit(1);
}
if (!migrate) {
  try {
    options.generateGeneral = configuredGeneralChatProvider(process.env, {
      integrated: integrated && postgresMode, legacyProvider: geminiMode || openaiMode
    });
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
let pool;
const tenantPools = [];
const tenants = new Map();
let directory;
if (loginMode) {
  try {
    options.authenticate = await loadLocalAuthenticator();
  } catch (error) {
    console.error(error.code === "ENOENT"
      ? "Local test accounts are missing. Run npm run login:setup first."
      : "Could not read the local account store.");
    process.exit(1);
  }
}
if (postgresMode) {
  const postgres = await import("./postgres-accounts.js").catch(() => {
    console.error("PostgreSQL driver is missing. Run npm ci in TrustGate-backend.");
    process.exit(1);
  });
  const { withPasswordPrompt } = await import("./password-prompt.js");
  const { createOrganizationDirectory, createOrganizationPool } = await import("./postgres-organizations.js");
  const { organizationBackend } = await import("./organization-backend.js");
  try {
    const orchestrator = migrate ? undefined : configuredModelOrchestrator(process.env, { required: production && integrated });
    if (orchestrator && !integrated) {
      throw Object.assign(new Error("Combined inspection requires integrated mode."), { code: "MODEL_MODE_REQUIRED" });
    }
    options.cloudVaultOrganizations = (process.env.TRUSTGATE_CLOUD_VAULT_ORGANIZATIONS ?? "").split(",").map(slug => slug.trim()).filter(Boolean);
    const env = migrate ? postgres.migrationEnvironment() : process.env;
    const password = (migrate ? process.env.PGMIGRATEPASSWORD : process.env.PGPASSWORD) ||
      await withPasswordPrompt(secret => secret(migrate ? "Migration database password: " : "Runtime database password: "));
    const databaseOptions = { env, tlsRequired: production };
    pool = createOrganizationPool(password, "default", databaseOptions);
    tenantPools.push(pool);
    pool.on("error", () => console.error("PostgreSQL connection interrupted."));
    if (!migrate && (production || process.env.TRUSTGATE_DEV_ALLOW_DB_OWNER !== "1")) await verifyRuntimePrivileges(pool);
    async function initialize() {
      directory = await createOrganizationDirectory(pool, { migrate });
      options.rateLimiter = await createPostgresRateLimiter(pool, {
        migrate, key: process.env.TRUSTGATE_RATE_LIMIT_KEY, required: production && !migrate
      });
      const embed = process.env.TRUSTGATE_VECTOR_RAG === "1"
        ? (await import("./local-embeddings.js")).embedLocally : undefined;
      for (const organization of await directory.list()) {
        const database = organization === "default" ? pool : createOrganizationPool(password, organization, databaseOptions);
        if (database !== pool) {
          tenantPools.push(database);
          database.on("error", () => console.error("PostgreSQL connection interrupted."));
        }
        tenants.set(organization, await organizationBackend(database, {
          organization, network: options.secureCookies, integrated, embed, migrate, orchestrator, passwordPolicy: options.passwordPolicy
        }));
      }
    }
    if (migrate) await withMigrationLock(pool, initialize);
    else await initialize();
  } catch (error) {
    console.error((error.message === "Run this command in an interactive terminal." ||
        ["VECTOR_NOT_AVAILABLE", "NETWORK_PASSWORDS_REQUIRED", "INVALID_MFA_KEY", "RUNTIME_DB_PRIVILEGES",
          "MIGRATION_DB_USER", "MIGRATION_BUSY", "RATE_LIMIT_KEY_REQUIRED", "DB_TLS_REQUIRED", "DB_MIGRATION_REQUIRED",
          "MODEL_MODE_REQUIRED", "MODEL_INSPECTION_REQUIRED", "MODEL_ENDPOINT_CONFIG"].includes(error.code))
      ? error.message : postgres.postgresErrorMessage(error));
    await Promise.allSettled(tenantPools.map(database => database.end()));
    process.exit(1);
  }
}
if (migrate) {
  await Promise.all(tenantPools.map(database => database.end()));
  console.log("TrustGate database migration completed.");
  process.exit(0);
}
if (geminiMode) {
  const { withPasswordPrompt } = await import("./password-prompt.js");
  const { createGeminiAnswerProvider, createGeminiGroundedProvider, createGeminiGeneralProvider } = await import("./gemini-answer.js");
  try {
    const key = process.env.GEMINI_API_KEY || await withPasswordPrompt((secret) => secret("Gemini API key: "));
    const geminiOptions = { apiKey: key, model: process.env.TRUSTGATE_GEMINI_MODEL };
    options.generateAnswer = createGeminiAnswerProvider(geminiOptions);
    if (integrated) {
      options.generateGrounded = createGeminiGroundedProvider(geminiOptions);
      options.generateGeneral = createGeminiGeneralProvider(geminiOptions);
    }
  } catch (error) {
    console.error(error.code === "ABORT_ERR" ? "Cancelled." : error.message);
    await Promise.allSettled(tenantPools.map(database => database.end()));
    process.exit(1);
  }
}
if (openaiMode) {
  const { withPasswordPrompt } = await import("./password-prompt.js");
  const { createOpenAIProviders } = await import("./openai-answer.js");
  try {
    const key = process.env.OPENAI_API_KEY || await withPasswordPrompt((secret) => secret("OpenAI API key: "));
    Object.assign(options, createOpenAIProviders({ apiKey: key, model: process.env.TRUSTGATE_OPENAI_MODEL }));
  } catch (error) {
    console.error(error.code === "ABORT_ERR" ? "Cancelled." : error.message);
    await Promise.allSettled(tenantPools.map(database => database.end()));
    process.exit(1);
  }
}
let server;
if (directory) {
  const { organizationRequestHandler } = await import("./organization-backend.js");
  const organizationService = tenant => tenants.get(tenant);
  const handlers = new Map([...tenants].map(([tenant, backend]) => [
    tenant, createServer({ ...options, ...backend, organizationService }).listeners("request")[0]
  ]));
  server = createHttpServer(httpOptions, organizationRequestHandler(directory, handlers, options));
  server.once("close", () => { void Promise.allSettled(tenantPools.map(database => database.end())); });
} else {
  server = createServer(options);
}

server.on("error", (error) => {
  console.error(error.code === "EADDRINUSE"
    ? `Port ${port} is already in use. Set PORT to a different port.`
    : `Could not start TrustGate: ${error.message}`);
  process.exitCode = 1;
  void Promise.allSettled(tenantPools.map(database => database.end()));
});

server.listen(port, bindHost, () => {
  console.log(`TrustGate ${postgresMode ? "PostgreSQL login mode" : loginMode ? "local login mode" : "local demo"} running at http://${bindHost}:${port}`);
  if (geminiMode) console.log("Gemini is enabled for the approved fictional demo topics.");
  if (openaiMode) console.log("OpenAI is enabled for approved sources.");
  if (integrated) console.log("Vault retrieval, inline guard and Admin incidents are enabled.");
});
