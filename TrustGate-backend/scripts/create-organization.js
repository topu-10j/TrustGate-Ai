import { initializePostgresAccounts, migrationEnvironment } from "../src/postgres-accounts.js";
import { makeLocalAccount, normalizeEmail, validCredentials } from "../src/local-accounts.js";
import { createOrganizationDirectory, createOrganizationPool, organizationSchema } from "../src/postgres-organizations.js";
import { withPasswordPrompt } from "../src/password-prompt.js";
import { configuredPasswordPolicy, validNewPassword, passwordPolicyMessage } from "../src/password-policy.js";

const [slug, name, admin] = process.argv.slice(2);
let pool;
let passwordPolicy;
try {
  passwordPolicy = configuredPasswordPolicy();
  const schema = organizationSchema(slug);
  const env = migrationEnvironment();
  const email = normalizeEmail(admin);
  if (slug === "default" || !name?.trim() || name.length > 100 || !validCredentials(email, "x")) throw new Error();
  const { db, account } = await withPasswordPrompt(async secret => {
    const db = env.PGMIGRATEPASSWORD || await secret("Migration database password: ");
    const password = await secret("New organization Admin password: ");
    const confirmation = await secret("Confirm Admin password: ");
    if (!validNewPassword(password, passwordPolicy)) throw new Error(passwordPolicyMessage(passwordPolicy));
    if (password !== confirmation) throw new Error("Passwords did not match. No organization was created.");
    return { db, account: await makeLocalAccount(email, "admin", password, passwordPolicy) };
  });
  pool = createOrganizationPool(db, "default", { env });
  await createOrganizationDirectory(pool);
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO public.trustgate_organizations (slug, name) VALUES ($1, $2)", [slug, name.trim()]);
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET LOCAL search_path = ${schema}`);
    await initializePostgresAccounts(client, [account], passwordPolicy);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => { discard = true; });
    throw error;
  } finally {
    client.release(discard);
  }
  console.log("Organization created. Run postgres:migrate and apply runtime grants before restarting the backend.");
} catch (error) {
  const safe = [passwordPolicy && passwordPolicyMessage(passwordPolicy), "Passwords did not match. No organization was created."];
  console.error(error.code === "INVALID_PASSWORD_POLICY" || safe.includes(error.message) ? error.message
    : "Organization creation failed. Check the slug, name, email, password confirmation and PostgreSQL privileges.");
  process.exitCode = 1;
} finally {
  await pool?.end();
}
