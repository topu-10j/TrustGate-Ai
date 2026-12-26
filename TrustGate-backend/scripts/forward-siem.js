import { connector } from "../src/security-connectors.js";
import { forwardSiemBatch } from "../src/postgres-siem.js";
import { createOrganizationDirectory, createOrganizationPool } from "../src/postgres-organizations.js";
import { verifyMigration, verifyRuntimePrivileges } from "../src/database-hardening.js";

// One bounded pass. Schedule this command using the deployment's job runner.
const pools = [];
try {
  const endpoint = connector(process.env, "TRUSTGATE_SIEM");
  if (!endpoint) throw new Error("SIEM is not configured.");
  const password = process.env.PGPASSWORD;
  const directoryPool = createOrganizationPool(password, "default");
  pools.push(directoryPool);
  await verifyRuntimePrivileges(directoryPool);
  const directory = await createOrganizationDirectory(directoryPool, { migrate: false });
  for (const organization of await directory.list()) {
    const pool = organization === "default" ? directoryPool : createOrganizationPool(password, organization);
    if (pool !== directoryPool) pools.push(pool);
    await verifyMigration(pool);
    const counts = await forwardSiemBatch(pool, organization, endpoint);
    console.log(JSON.stringify(counts));
  }
} catch {
  console.error("SIEM forwarding failed. Check connector configuration and database readiness.");
  process.exitCode = 1;
} finally {
  await Promise.allSettled(pools.map(pool => pool.end()));
}
