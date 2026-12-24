const migrationVersion = 31;

export async function verifyRuntimePrivileges(pool) {
  const { rows: [role] } = await pool.query(`
    SELECT current_schema() AS schema_name,
      r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls
      OR pg_has_role(d.datdba, 'MEMBER')
      OR has_database_privilege(current_database(), 'CREATE')
      OR EXISTS (SELECT 1 FROM pg_roles privileged WHERE privileged.rolname IN (
        'pg_read_all_data', 'pg_write_all_data', 'pg_read_server_files', 'pg_write_server_files', 'pg_execute_server_program'
      ) AND pg_has_role(privileged.oid, 'MEMBER'))
      OR EXISTS (SELECT 1 FROM pg_namespace n
        WHERE (n.nspname = current_schema() OR n.nspname = 'public' OR n.nspname LIKE 'trustgate_org_%')
          AND has_schema_privilege(n.oid, 'CREATE'))
      OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE (n.nspname = 'public' OR n.nspname LIKE 'trustgate_org_%')
          AND c.relname LIKE 'trustgate_%' AND pg_has_role(c.relowner, 'MEMBER')) AS elevated
    FROM pg_roles r JOIN pg_database d ON d.datname = current_database() WHERE r.rolname = current_user
  `);
  if (!role || role.elevated || !role.schema_name) {
    throw Object.assign(new Error("Use a restricted PostgreSQL runtime role. See the database grants in the backend README."), { code: "RUNTIME_DB_PRIVILEGES" });
  }
}

export async function withMigrationLock(pool, work) {
  const client = await pool.connect();
  let disconnected = false;
  const lost = () => { disconnected = true; };
  client.on("error", lost);
  try {
    const { rows } = await client.query("SELECT pg_try_advisory_lock(18473, 15) AS acquired");
    if (!rows[0]?.acquired) throw Object.assign(new Error("Another database migration is running."), { code: "MIGRATION_BUSY" });
    const result = await work();
    if (disconnected) throw new Error("The migration lock connection closed.");
    return result;
  } finally {
    client.removeListener("error", lost);
    client.release(true);
  }
}

export async function verifyMigration(pool) {
  const { rows } = await pool.query("SELECT version FROM trustgate_database_version WHERE version = $1", [migrationVersion])
    .catch(error => { if (error.code !== "42P01") throw error; return { rows: [] }; });
  if (!rows.length) throw Object.assign(new Error("Run npm run postgres:migrate before starting the runtime."),
    { code: "DB_MIGRATION_REQUIRED" });
}

export async function recordMigration(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trustgate_database_version (version INTEGER PRIMARY KEY);
    CREATE INDEX IF NOT EXISTS trustgate_sessions_email_idx ON trustgate_sessions(email);
    CREATE INDEX IF NOT EXISTS trustgate_history_retention_idx ON trustgate_chat_history(created_at, id);
    CREATE INDEX IF NOT EXISTS trustgate_audit_retention_idx ON trustgate_audit_events(occurred_at, id);
    CREATE INDEX IF NOT EXISTS trustgate_history_vault_ids_idx ON trustgate_chat_history USING gin(vault_ids);
    CREATE INDEX IF NOT EXISTS trustgate_incidents_document_idx ON trustgate_incidents(document_id);
    CREATE INDEX IF NOT EXISTS trustgate_slack_document_idx ON trustgate_slack_imports(document_id);
    CREATE TABLE IF NOT EXISTS trustgate_workspace_profile (
      singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
      name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
      version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
    );
    CREATE TABLE IF NOT EXISTS trustgate_deleted_slack_sources (source_hash CHAR(64) PRIMARY KEY);
    CREATE INDEX IF NOT EXISTS trustgate_vault_pending_idx ON trustgate_vault_documents(scan_retry_at, created_at, id)
      WHERE scan_status = 'pending_scan' AND archived_at IS NULL;
    DO $migration$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid = 'trustgate_accounts'::regclass AND conname = 'trustgate_account_role_fk') THEN
        ALTER TABLE trustgate_accounts ADD CONSTRAINT trustgate_account_role_fk
          FOREIGN KEY (role) REFERENCES trustgate_roles(name) NOT VALID;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid = 'trustgate_mfa'::regclass AND conname = 'trustgate_mfa_state_check') THEN
        ALTER TABLE trustgate_mfa ADD CONSTRAINT trustgate_mfa_state_check CHECK (
          (pending_secret IS NULL) = (pending_until IS NULL)
          AND (enabled_secret IS NULL OR pending_secret IS NULL)
          AND attempts BETWEEN 0 AND 5 AND last_step >= -1
        ) NOT VALID;
      END IF;
    END;
    $migration$;
    INSERT INTO trustgate_database_version (version) VALUES (${migrationVersion}) ON CONFLICT DO NOTHING;
  `);
}
