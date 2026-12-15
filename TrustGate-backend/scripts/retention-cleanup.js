import { createOrganizationDirectory, createOrganizationPool, validOrganization } from "../src/postgres-organizations.js";
import { runRetention, retentionPolicy } from "../src/retention.js";

let directoryPool;
try {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const scope = args.find(arg => arg.startsWith("--organization="))?.slice(15);
  if (args.some(arg => arg !== "--apply" && arg !== "--dry-run" && !arg.startsWith("--organization=")) ||
      (apply && args.includes("--dry-run")) || (scope !== undefined && !validOrganization(scope))) {
    throw new Error("Invalid arguments.");
  }
  const user = process.env.PGRETENTIONUSER;
  const password = process.env.PGRETENTIONPASSWORD;
  if (!user || !password || user === (process.env.PGUSER || "trustgate_app") || user === process.env.PGMIGRATEUSER) {
    throw new Error("A separate retention database role is required.");
  }
  const env = { ...process.env, PGUSER: user };
  const tlsRequired = process.env.NODE_ENV === "production" || process.env.TRUSTGATE_SECURE_COOKIES === "1" ||
    process.env.TRUSTGATE_BIND_HOST === "0.0.0.0";
  const policy = retentionPolicy();
  directoryPool = createOrganizationPool(password, "default", { env, tlsRequired });
  directoryPool.on("error", () => { process.exitCode = 1; });
  const directory = await createOrganizationDirectory(directoryPool, { migrate: false });
  const organizations = (await directory.list()).filter(slug => !scope || scope === slug);
  if (scope && organizations.length !== 1) throw new Error("Unregistered tenant.");
  for (const org of organizations) {
    const tenantPool = org === "default" ? directoryPool : createOrganizationPool(password, org, { env, tlsRequired });
    tenantPool.on("error", () => { process.exitCode = 1; });
    try {
      console.log(JSON.stringify({ organization: org, dryRun: !apply, ...await runRetention(tenantPool, policy, { dryRun: !apply }) }));
    } catch {
      console.error("Retention cleanup failed for one organization.");
      process.exitCode = 1;
    } finally {
      if (tenantPool !== directoryPool) await tenantPool.end();
    }
  }
} catch {
  console.error("Retention cleanup failed. Check the retention role, registration, flags and database configuration.");
  process.exitCode = 1;
} finally {
  await directoryPool?.end();
}
