import { withPasswordPrompt } from "../src/password-prompt.js";
import { createOrganizationPool } from "../src/postgres-organizations.js";
import { normalizeEmail, validCredentials } from "../src/local-accounts.js";
import { createPostgresVault } from "../src/postgres-vault.js";
import { createPostgresKnowledge } from "../src/postgres-knowledge.js";
import {
  runExclusiveVaultCycle,
  runVaultScheduler,
  vaultPollInterval
} from "../src/vault-scheduler.js";
import { readSlackMessages } from "../src/slack-reader.js";
import { embedLocally } from "../src/local-embeddings.js";
import { verifyMigration, verifyRuntimePrivileges } from "../src/database-hardening.js";
import { postgresErrorMessage } from "../src/postgres-accounts.js";
import { configuredModelOrchestrator } from "../src/model-orchestrator.js";
import { processVaultQueue } from "../src/vault-queue.js";
import { scanPrompt } from "../src/scanner.js";

let pool;
let stop;
try {
  const operation = process.argv[2];
  if (!["scan", "watch", "slack"].includes(operation)) throw new Error("Unknown Vault tool.");
  const production = process.env.NODE_ENV === "production" || process.env.TRUSTGATE_BIND_HOST === "0.0.0.0" ||
    process.env.TRUSTGATE_SECURE_COOKIES === "1";
  const orchestrator = operation === "slack" ? undefined : configuredModelOrchestrator(process.env, { required: production });
  const inspectQueue = (store, scan, options) => processVaultQueue(store, scan, {
    ...options, orchestrator, scanInstructions: scanPrompt
  });
  const intervalMs = operation === "watch" ? vaultPollInterval(process.env.TRUSTGATE_VAULT_POLL_MS) : undefined;
  const keys = {
    db: process.env.PGPASSWORD,
    slack: operation === "slack" ? process.env.SLACK_BOT_TOKEN : undefined
  };
  if (!keys.db || (operation === "slack" && !keys.slack)) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new Error(operation === "slack"
        ? "Set PGPASSWORD and SLACK_BOT_TOKEN for unattended Slack imports."
        : "Set PGPASSWORD for unattended Vault scanning.");
    }
    await withPasswordPrompt(async (secret) => {
      keys.db ||= await secret("Database password for trustgate_app: ");
      if (operation === "slack") keys.slack ||= await secret("Slack bot token: ");
    });
  }
  const organization = process.env.TRUSTGATE_ORGANIZATION ?? "default";
  const slackAdmin = normalizeEmail(process.env.TRUSTGATE_SLACK_ADMIN ??
    (organization === "default" ? "admin@trustgate.example" : ""));
  if (operation === "slack" && !validCredentials(slackAdmin, "x")) throw new Error("Set TRUSTGATE_SLACK_ADMIN for this organization.");
  pool = createOrganizationPool(keys.db, organization, { tlsRequired: production });
  pool.on("error", () => console.error("Vault PostgreSQL connection interrupted."));
  let knowledge;
  async function initialize() {
    if (knowledge) return knowledge;
    if (production || process.env.TRUSTGATE_DEV_ALLOW_DB_OWNER !== "1") await verifyRuntimePrivileges(pool);
    await verifyMigration(pool);
    if (organization !== "default") {
      const { rowCount } = await pool.query("SELECT 1 FROM public.trustgate_organizations WHERE slug = $1", [organization]);
      if (!rowCount) throw new Error("Unknown organization.");
    }
    await createPostgresVault(pool, { migrate: false });
    knowledge = await createPostgresKnowledge(pool, {
      embed: process.env.TRUSTGATE_VECTOR_RAG === "1" ? embedLocally : undefined,
      isolatedSchema: organization !== "default", migrate: false
    });
    return knowledge;
  }

  function report(result) {
    if (result.skipped) {
      console.log("Vault cycle skipped: another worker holds the lock.");
      return;
    }

    const { clean, rejected, unchanged, deferred } = result;

    console.log(
      `Vault cycle: ${clean} indexed, ${rejected} rejected, ${unchanged} unchanged, ${deferred} deferred.`
    );
  }

  if (operation === "watch") {
    const controller = new AbortController();

    stop = () => {
      if (!controller.signal.aborted) {
        console.log("Vault worker stopping after any in-progress document...");
        controller.abort();
      }
    };

    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);

    console.log(`Vault watcher started with a ${intervalMs} ms polling interval.`);
    await runVaultScheduler({
      async cycle() {
        const store = await initialize();
        if (!controller.signal.aborted) return runExclusiveVaultCycle(pool, store, inspectQueue, controller.signal);
      },
      signal: controller.signal,
      intervalMs,
      onResult: result => { if (result) report(result); },
      onError: message => console.error(message)
    });

  } else if (operation === "scan") {
    const result = await runExclusiveVaultCycle(pool, await initialize(), inspectQueue);
    report(result);

    if (!result.skipped && result.deferred) {
      process.exitCode = 1;
    }
  } else {
    await initialize();
    const messages = await readSlackMessages({ token: keys.slack, channel: process.argv[3] });
    let imported = 0;
    for (const message of messages) {
      if (await knowledge.importSlackMessage(message, slackAdmin)) imported++;
    }
    console.log(`Slack import: ${imported} new messages, ${messages.length - imported} duplicates. New records are confidential and pending scan.`);
  }
} catch (error) {
  const code = error.code;
  if (["DB_TLS_REQUIRED", "DB_MIGRATION_REQUIRED", "RUNTIME_DB_PRIVILEGES"].includes(code)) {
    console.error(postgresErrorMessage(error));
  } else if (code === "28P01" || code === "3D000" || code === "ECONNREFUSED") {
    console.error("Could not connect to the TrustGate PostgreSQL database. Check the service and database password.");
  } else if (code === "MODEL_INSPECTION_REQUIRED" || code === "MODEL_ENDPOINT_CONFIG") {
    console.error(error.message);
  } else if (code === "VECTOR_NOT_AVAILABLE") {
    console.error("Enable pgvector in the TrustGate database for vector indexing.");
  } else if (code === "ABORT_ERR") {
    console.error("Cancelled.");
  } else {
    const messages = new Set([
      "Unknown Vault tool.",
      "Unknown organization.",
      "Invalid organization.",
      "Set TRUSTGATE_SLACK_ADMIN for this organization.",
      "Invalid PostgreSQL port.",
      "Invalid Vault polling interval. Set TRUSTGATE_VAULT_POLL_MS to an integer from 1000 to 300000.",
      "Set PGPASSWORD and SLACK_BOT_TOKEN for unattended Slack imports.",
      "Set PGPASSWORD for unattended Vault scanning.",
      "Enter a Slack channel ID, not a URL.",
      "Enter a Slack bot token.",
      "Could not reach Slack.",
      "Slack rate limit reached. Try again later.",
      "Slack could not read that channel.",
      "Slack could not read that channel. Check the bot's membership and history scope."
    ]);
    console.error(messages.has(error.message) ? error.message : "Could not complete the Vault operation.");
  }
  process.exitCode = 1;
} finally {
  try {
    await pool?.end();
  } catch {
    console.error("Could not close the Vault PostgreSQL pool.");
    process.exitCode = 1;
  } finally {
    if (stop) {
      process.removeListener("SIGINT", stop);
      process.removeListener("SIGTERM", stop);
      console.log("Vault watcher stopped.");
    }
  }
}
