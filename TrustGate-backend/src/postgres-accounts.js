import pg from "pg";
import { readFileSync } from "node:fs";
import { createPasswordVerifier } from "./local-accounts.js";
import { strongPasswordPolicy, networkPasswordComparison } from "./password-policy.js";

const { Pool } = pg;

const schema = `
  CREATE TABLE IF NOT EXISTS trustgate_accounts (
    email TEXT PRIMARY KEY CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
    role TEXT NOT NULL CHECK (role IN ('intern', 'employee', 'admin')),
    salt TEXT NOT NULL CHECK (length(salt) = 22),
    hash TEXT NOT NULL CHECK (length(hash) = 43),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`;

export function postgresTls(env, required = false) {
  const mode = env.PGSSLMODE ?? "disable";
  if (mode === "disable" && !required) return false;
  if (mode !== "verify-full") {
    throw Object.assign(new Error("Set PGSSLMODE=verify-full for verified PostgreSQL TLS."), { code: "DB_TLS_REQUIRED" });
  }
  return {
    rejectUnauthorized: true,
    minVersion: "TLSv1.2",
    ...(env.PGSSLROOTCERT ? { ca: readFileSync(env.PGSSLROOTCERT, "utf8") } : {})
  };
}

export function createPostgresPool(password, env = process.env, schema, tlsRequired = false) {
  if (typeof password !== "string" || !password) throw new Error("Enter the database password.");
  const port = Number(env.PGPORT || 5432);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PostgreSQL port.");
  return new Pool({
    host: env.PGHOST || "127.0.0.1",
    port,
    user: env.PGUSER || "trustgate_app",
    database: env.PGDATABASE || "trustgate",
    password,
    ssl: postgresTls(env, tlsRequired || env.TRUSTGATE_REQUIRE_DB_TLS === "1" || env.NODE_ENV === "production"),
    ...(schema ? { options: `-c search_path=${schema},pg_temp` } : {}),
    connectionTimeoutMillis: 5000,
    statement_timeout: 5000,
    max: 5
  });
}

export async function verifyPostgresSchema(pool) {
  await pool.query("SELECT email, role, salt, hash FROM trustgate_accounts LIMIT 0");
}

export function createPostgresAuthenticator(pool, { network = false, managed = false, passwordPolicy = strongPasswordPolicy } = {}) {
  const verifyPassword = createPasswordVerifier(managed ? role => /^[a-z][a-z0-9_-]{0,31}$/.test(role) : undefined);
  return async (email, password) => {
    const result = await pool.query(
      (managed ? "SELECT email, role, salt, hash, version FROM trustgate_accounts WHERE email = $1 AND active" :
        "SELECT email, role, salt, hash FROM trustgate_accounts WHERE email = $1") +
        (network ? ` AND password_policy ${networkPasswordComparison(passwordPolicy)}` : ""),
      [email]
    );
    const account = await verifyPassword(result.rows[0], password);
    return managed && account ? { ...account, version: result.rows[0].version } : account;
  };
}

export async function initializePostgresAccounts(client, accounts, passwordPolicy = strongPasswordPolicy) {
  await client.query(schema);
  await client.query("ALTER TABLE trustgate_accounts ADD COLUMN IF NOT EXISTS password_policy TEXT NOT NULL DEFAULT 'local'");
  for (const account of accounts) {
    await client.query(
      "INSERT INTO trustgate_accounts (email, role, salt, hash, password_policy) VALUES ($1, $2, $3, $4, $5)",
      [account.email, account.role, account.salt, account.hash, passwordPolicy.storage]
    );
  }
}

export async function provisionPostgresAccounts(pool, accounts, passwordPolicy) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await initializePostgresAccounts(client, accounts, passwordPolicy);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export function postgresErrorMessage(error) {
  switch (error.code) {
    case "ECONNREFUSED": return "PostgreSQL is not accepting connections. Check that the Windows service is running.";
    case "28P01": return "PostgreSQL rejected the database password. Use the password for trustgate_app.";
    case "3D000": return "Database trustgate was not found.";
    case "42P01": return "TrustGate account tables are missing. Run npm run postgres:setup first.";
    case "23505": return "Test accounts already exist. No existing passwords were overwritten.";
    case "ABORT_ERR": return "Password entry cancelled.";
    case "DB_TLS_REQUIRED":
    case "INVALID_PASSWORD_POLICY":
    case "DB_MIGRATION_REQUIRED":
    case "RUNTIME_DB_PRIVILEGES":
    case "MIGRATION_DB_USER": return error.message;
    default: return "Could not complete the PostgreSQL operation.";
  }
}

export function migrationEnvironment(env = process.env) {
  if (!env.PGMIGRATEUSER || env.PGMIGRATEUSER === (env.PGUSER || "trustgate_app")) {
    throw Object.assign(new Error("Set PGMIGRATEUSER to a role distinct from PGUSER."), { code: "MIGRATION_DB_USER" });
  }
  return { ...env, PGUSER: env.PGMIGRATEUSER };
}

export async function requireNetworkAccounts(pool, { migrate = true, passwordPolicy = strongPasswordPolicy } = {}) {
  if (migrate) await pool.query("ALTER TABLE trustgate_accounts ADD COLUMN IF NOT EXISTS password_policy TEXT NOT NULL DEFAULT 'local'");
  const { rows } = await pool.query(`SELECT count(*)::int AS weak FROM trustgate_accounts WHERE NOT (password_policy ${networkPasswordComparison(passwordPolicy)})`);
  if (rows[0].weak !== 0) {
    const error = new Error("Rotate accounts that do not meet the network password policy before startup. Use npm run postgres:network-passwords for the three seeded demo accounts.");
    error.code = "NETWORK_PASSWORDS_REQUIRED";
    throw error;
  }
}

export async function rotateNetworkAccounts(pool, records, passwordPolicy = strongPasswordPolicy) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(18473, 3)");
    await client.query("ALTER TABLE trustgate_accounts ADD COLUMN IF NOT EXISTS password_policy TEXT NOT NULL DEFAULT 'local'");
    await client.query("ALTER TABLE trustgate_accounts ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 0");
    const { rows: [storage] } = await client.query("SELECT to_regclass('trustgate_sessions') IS NOT NULL AS has_sessions");
    for (const record of records) {
      const result = await client.query(`
        UPDATE trustgate_accounts SET salt = $3, hash = $4, password_policy = $5, version = version + 1
        WHERE email = $1 AND role = $2
      `, [record.email, record.role, record.salt, record.hash, passwordPolicy.storage]);
      if (result.rowCount !== 1) throw new Error("Local test accounts were not found; no passwords were changed.");
      if (storage.has_sessions) await client.query("DELETE FROM trustgate_sessions WHERE email = $1", [record.email]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => { discard = true; });
    throw error;
  } finally {
    client.release(discard);
  }
}
