import { createHash } from "node:crypto";
import { builtinPermissions } from "./policy.js";
import { strongPasswordPolicy } from "./password-policy.js";

const lock = "SELECT pg_advisory_xact_lock(18473, 3)";

export class AccessAdminError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const conflict = () => new AccessAdminError(409, "STALE_VERSION", "Reload the record before applying changes.");
const missing = () => new AccessAdminError(404, "RECORD_NOT_FOUND", "The requested record was not found.");

export async function createPostgresAccessAdmin(pool, { migrate = true, passwordPolicy = strongPasswordPolicy } = {}) {
  async function transaction(work) {
    const client = await pool.connect();
    let discard = false;
    try {
      await client.query("BEGIN");
      await client.query(lock);
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => { discard = true; });
      if (error.code === "23505") throw new AccessAdminError(409, "ALREADY_EXISTS", "The record already exists.");
      throw error;
    } finally {
      client.release(discard);
    }
  }

  if (migrate) await transaction(async client => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS trustgate_roles (
        name TEXT PRIMARY KEY CHECK (name ~ '^[a-z][a-z0-9_-]{0,31}$'),
        permissions TEXT[] NOT NULL,
        version INTEGER NOT NULL DEFAULT 0
      );
      ALTER TABLE trustgate_accounts ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE trustgate_accounts ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE trustgate_accounts ADD COLUMN IF NOT EXISTS password_policy TEXT NOT NULL DEFAULT 'local';
      ALTER TABLE trustgate_vault_documents ADD COLUMN IF NOT EXISTS scope_version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE trustgate_audit_events ADD COLUMN IF NOT EXISTS actor_email TEXT;
      ALTER TABLE trustgate_audit_events ADD COLUMN IF NOT EXISTS target TEXT;
    `);
    for (const [name, permissions] of Object.entries(builtinPermissions)) {
      await client.query("INSERT INTO trustgate_roles (name, permissions) VALUES ($1, $2) ON CONFLICT DO NOTHING", [name, permissions]);
    }
    await client.query(`
      ALTER TABLE trustgate_accounts DROP CONSTRAINT IF EXISTS trustgate_accounts_role_check;
      ALTER TABLE trustgate_sessions DROP CONSTRAINT IF EXISTS trustgate_sessions_role_check;
      ALTER TABLE trustgate_audit_events DROP CONSTRAINT IF EXISTS trustgate_audit_events_role_check;
      ALTER TABLE IF EXISTS trustgate_chat_history DROP CONSTRAINT IF EXISTS trustgate_chat_history_role_at_write_check;
      ALTER TABLE IF EXISTS trustgate_incidents DROP CONSTRAINT IF EXISTS trustgate_incidents_actor_role_check;
    `);
  });

  async function change(actor, action, target, apply) {
    return transaction(async client => {
      const { rowCount } = await client.query(`
        SELECT 1 FROM trustgate_accounts a JOIN trustgate_sessions s ON s.email = a.email
        WHERE a.email = $1 AND a.active AND a.role = 'admin'
          AND s.token_hash = $2 AND s.expires_at > clock_timestamp()
      `, [actor.email, createHash("sha256").update(actor.token).digest("hex")]);
      if (!rowCount) throw new AccessAdminError(403, "ACCESS_DENIED", "An active Admin session is required.");
      const value = await apply(client);
      await client.query(`
        INSERT INTO trustgate_audit_events (occurred_at, role, decision, reason_code, actor_email, target)
        VALUES (clock_timestamp(), 'admin', 'allowed', $1, $2, $3)
      `, [action, actor.email, target]);
      return value;
    });
  }

  async function checkRole(client, role) {
    const { rowCount } = await client.query("SELECT 1 FROM trustgate_roles WHERE name = $1", [role]);
    if (!rowCount) throw new AccessAdminError(400, "INVALID_ROLE", "Select an existing role.");
  }

  return {
    async workspace(organization) {
      const { rows } = await pool.query(`
        SELECT o.slug, COALESCE(p.name, o.name) AS name, COALESCE(p.version, 0) AS version
        FROM public.trustgate_organizations o
        LEFT JOIN trustgate_workspace_profile p ON p.singleton WHERE o.slug = $1
      `, [organization]);
      return rows[0];
    },
    updateWorkspace(actor, organization, { name, version }) {
      return change(actor, "WORKSPACE_UPDATED", organization, async client => {
        const result = version === 0
          ? await client.query(`
              INSERT INTO trustgate_workspace_profile (name) VALUES ($1)
              ON CONFLICT DO NOTHING RETURNING name, version
            `, [name])
          : await client.query(`
              UPDATE trustgate_workspace_profile SET name = $1, version = version + 1
              WHERE singleton AND version = $2 RETURNING name, version
            `, [name, version]);
        if (!result.rows.length) throw conflict();
        return { slug: organization, ...result.rows[0] };
      });
    },
    deleteArchivedDocument(actor, id) {
      return change(actor, "DOCUMENT_PERMANENTLY_DELETED", id, async client => {
        const { rows: [document] } = await client.query(
          "SELECT archived_at FROM trustgate_vault_documents WHERE id = $1 FOR UPDATE", [id]
        );
        if (!document) throw missing();
        if (!document.archived_at) throw new AccessAdminError(409, "DOCUMENT_ACTIVE", "Archive the document before deleting it.");
        await client.query("DELETE FROM trustgate_chat_history WHERE vault_ids @> ARRAY[$1::uuid]", [id]);
        await client.query("UPDATE trustgate_incidents SET document_id = NULL WHERE document_id = $1", [id]);
        await client.query(`
          WITH removed AS (DELETE FROM trustgate_slack_imports WHERE document_id = $1 RETURNING source_key)
          INSERT INTO trustgate_deleted_slack_sources (source_hash)
          SELECT encode(sha256(convert_to(source_key, 'UTF8')), 'hex') FROM removed WHERE true ON CONFLICT DO NOTHING
        `, [id]);
        const deleted = await client.query("DELETE FROM trustgate_vault_documents WHERE id = $1 AND archived_at IS NOT NULL", [id]);
        if (deleted.rowCount !== 1) throw conflict();
      });
    },
    async getUserVersion(email) {
      const { rows } = await pool.query("SELECT version FROM trustgate_accounts WHERE email = $1", [email]);
      return rows[0]?.version;
    },
    async getDocumentScopeVersion(id) {
      const { rows } = await pool.query("SELECT scope_version FROM trustgate_vault_documents WHERE id = $1", [id]);
      return rows[0]?.scope_version;
    },
    updateDocumentScopes(actor, id, scopes, version) {
      return change(actor, "DOCUMENT_SCOPES_UPDATED", id, async client => {
        const { rows: [document] } = await client.query(
          "SELECT scope_version FROM trustgate_vault_documents WHERE id = $1 AND archived_at IS NULL FOR UPDATE", [id]
        );
        if (!document) throw missing();
        if (version !== document.scope_version) throw conflict();
        await client.query("DELETE FROM trustgate_document_scopes WHERE document_id = $1", [id]);
        await client.query(`
          INSERT INTO trustgate_document_scopes (document_id, kind, value)
          SELECT $1, kind, value FROM unnest($2::text[], $3::text[]) AS scopes(kind, value)
        `, [id, scopes.map(scope => scope.kind), scopes.map(scope => scope.value)]);
        await client.query("UPDATE trustgate_vault_documents SET scope_version = scope_version + 1 WHERE id = $1", [id]);
        return version + 1;
      });
    },
    async listUsers(after, { search = "", role = null, active = null, limit = 100 } = {}) {
      const { rows } = await pool.query(`
        SELECT a.email, a.role, a.active, a.version, COALESCE(
          (SELECT json_agg(json_build_object('kind', s.kind, 'value', s.value) ORDER BY s.kind, s.value)
           FROM trustgate_account_scopes s WHERE s.email = a.email), '[]'::json) AS scopes
        FROM trustgate_accounts a WHERE a.email > $1
          AND strpos(a.email, $2) > 0
          AND ($3::text IS NULL OR a.role = $3)
          AND ($4::boolean IS NULL OR a.active = $4)
        ORDER BY a.email LIMIT $5
      `, [after, search, role, active, limit]);
      return rows;
    },
    async listRoles() {
      return (await pool.query("SELECT name, permissions, version FROM trustgate_roles ORDER BY name")).rows;
    },
    createUser(actor, email, role, password) {
      return change(actor, "USER_CREATED", email, async client => {
        await checkRole(client, role);
        const { rows } = await client.query(`
          INSERT INTO trustgate_accounts (email, role, salt, hash, password_policy)
          VALUES ($1, $2, $3, $4, $5) RETURNING email, role, active, version
        `, [email, role, password.salt, password.hash, passwordPolicy.storage]);
        return rows[0];
      });
    },
    updateUser(actor, email, patch, action = "USER_UPDATED") {
      return change(actor, action, email, async client => {
        const { rows: [current] } = await client.query(
          "SELECT role, active, version FROM trustgate_accounts WHERE email = $1 FOR UPDATE", [email]
        );
        if (!current) throw missing();
        if (patch.version !== undefined && current.version !== patch.version) throw conflict();
        const role = patch.role ?? current.role;
        const active = patch.active ?? current.active;
        if (patch.role !== undefined) await checkRole(client, role);
        if (current.active && current.role === "admin" && (!active || role !== "admin")) {
          const { rowCount } = await client.query(
            "SELECT 1 FROM trustgate_accounts WHERE active AND role = 'admin' AND email <> $1 LIMIT 1", [email]
          );
          if (!rowCount) throw new AccessAdminError(409, "LAST_ADMIN", "Keep at least one active administrator.");
        }
        const { rows } = await client.query(`
          UPDATE trustgate_accounts SET role = $2, active = $3, version = version + 1,
            salt = COALESCE($4, salt), hash = COALESCE($5, hash),
            password_policy = CASE WHEN $5::text IS NULL THEN password_policy ELSE $6::text END
          WHERE email = $1 RETURNING email, role, active, version
        `, [email, role, active, patch.password?.salt ?? null, patch.password?.hash ?? null, passwordPolicy.storage]);
        if (patch.scopes) {
          await client.query("DELETE FROM trustgate_account_scopes WHERE email = $1", [email]);
          await client.query(`
            INSERT INTO trustgate_account_scopes (email, kind, value)
            SELECT $1, kind, value FROM unnest($2::text[], $3::text[]) AS scopes(kind, value)
          `, [email, patch.scopes.map(scope => scope.kind), patch.scopes.map(scope => scope.value)]);
        }
        await client.query("DELETE FROM trustgate_sessions WHERE email = $1", [email]);
        return rows[0];
      });
    },
    saveRole(actor, name, permissions, version) {
      return change(actor, version === undefined ? "ROLE_CREATED" : "ROLE_UPDATED", name, async client => {
        if (Object.hasOwn(builtinPermissions, name)) {
          throw new AccessAdminError(403, "BUILTIN_ROLE", "Built-in roles cannot be changed.");
        }
        const { rows } = version === undefined
          ? await client.query("INSERT INTO trustgate_roles (name, permissions) VALUES ($1, $2) RETURNING name, permissions, version", [name, permissions])
          : await client.query(`
              UPDATE trustgate_roles SET permissions = $2, version = version + 1
              WHERE name = $1 AND version = $3 RETURNING name, permissions, version
            `, [name, permissions, version]);
        if (!rows.length) throw conflict();
        if (version !== undefined) {
          await client.query("UPDATE trustgate_accounts SET version = version + 1 WHERE role = $1", [name]);
          await client.query("DELETE FROM trustgate_sessions s USING trustgate_accounts a WHERE s.email = a.email AND a.role = $1", [name]);
        }
        return rows[0];
      });
    }
  };
}
