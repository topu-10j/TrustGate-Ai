import { createServer as createHttpServer } from "node:http";
import { createServer } from "./server.js";
import { loadLocalAuthenticator } from "./local-accounts.js";
import { deploymentConfig } from "./deployment.js";

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT must be a whole number from 1 to 65535.");
  process.exit(1);
}

const loginMode = process.argv.includes("--login");
const postgresMode = process.argv.includes("--postgres");
const geminiMode = process.argv.includes("--gemini");
const integrated = process.argv.includes("--integrated");
const openaiMode = process.argv.includes("--openai");
let config;
try { config = deploymentConfig(process.env, postgresMode); }
catch (error) {
  console.error(error.message);
  process.exit(1);
}
const { bindHost, ...options } = config;
if ((geminiMode || openaiMode || integrated) && !postgresMode) {
  console.error("This mode requires PostgreSQL-backed login.");
  process.exit(1);
}
if ((loginMode && postgresMode) || (geminiMode && openaiMode)) {
  console.error("Choose one login mode and one answer provider.");
  process.exit(1);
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
    const password = process.env.PGPASSWORD || await withPasswordPrompt(
      (secret) => secret("Database password for trustgate_app: ")
    );
    pool = createOrganizationPool(password, "default");
    tenantPools.push(pool);
    pool.on("error", () => console.error("PostgreSQL connection interrupted."));
    directory = await createOrganizationDirectory(pool);
    const embed = process.env.TRUSTGATE_VECTOR_RAG === "1"
      ? (await import("./local-embeddings.js")).embedLocally : undefined;
    for (const organization of await directory.list()) {
      const database = organization === "default" ? pool : createOrganizationPool(password, organization);
      if (database !== pool) {
        tenantPools.push(database);
        database.on("error", () => console.error("PostgreSQL connection interrupted."));
      }
      tenants.set(organization, await organizationBackend(database, {
        organization, network: options.secureCookies, integrated, embed
      }));
    }
  } catch (error) {
    console.error((error.message === "Run this command in an interactive terminal." || ["VECTOR_NOT_AVAILABLE", "NETWORK_PASSWORDS_REQUIRED", "INVALID_MFA_KEY"].includes(error.code))
      ? error.message : postgres.postgresErrorMessage(error));
    await Promise.allSettled(tenantPools.map(database => database.end()));
    process.exit(1);
  }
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
  server = createHttpServer(organizationRequestHandler(directory, handlers));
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
