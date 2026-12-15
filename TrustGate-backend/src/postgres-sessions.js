import { createHash } from "node:crypto";
import { organizationSchema } from "./postgres-organizations.js";
import { strongPasswordPolicy, networkPasswordComparison } from "./password-policy.js";

const SESSION_LIMIT_LOCK_KEY = 54_665_084;

const schema = `
  CREATE TABLE IF NOT EXISTS trustgate_sessions (
    token_hash CHAR(64) PRIMARY KEY,
    email TEXT NOT NULL REFERENCES trustgate_accounts(email) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('intern', 'employee', 'admin')),
    expires_at TIMESTAMPTZ NOT NULL,
    chat_revision INTEGER NOT NULL DEFAULT 0 CHECK (chat_revision >= 0),
    last_question TEXT
  );
  CREATE INDEX IF NOT EXISTS trustgate_sessions_expiry_idx
    ON trustgate_sessions (expires_at);
`;

function hashToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function sessionFromRow(row) {
  return {
    role: row.role,
    email: row.email,
    ...(row.permissions === undefined ? {} : { permissions: row.permissions, version: row.version }),
    expiresAt: new Date(row.expires_at).getTime(),
    chatRevision: row.chat_revision,
    ...(row.last_question === null ? {} : { lastQuestion: row.last_question })
  };
}

export async function createPostgresSessionStore(pool, { network = false, managed = false, organization, migrate = true,
  passwordPolicy = strongPasswordPolicy } = {}) {
  if (migrate) await pool.query(schema);
  await pool.query("DELETE FROM trustgate_sessions WHERE expires_at <= clock_timestamp()");
  const networkFilter = network ? `AND a.password_policy ${networkPasswordComparison(passwordPolicy)}` : "";

  return {
    async create(token, session, limit, previous, source) {
      const client = await pool.connect();
      let discard = false;
      try {
        await client.query("BEGIN");
        if (managed) {
          await client.query("SELECT pg_advisory_xact_lock(18473, 3)");
          const { rowCount } = await client.query(
            "SELECT 1 FROM trustgate_accounts WHERE email = $1 AND active AND role = $2 AND version = $3 FOR UPDATE",
            [session.email, session.role, session.version]
          );
          if (!rowCount) throw Object.assign(new Error("Account changed during sign-in."), { code: "ACCOUNT_CHANGED" });
        }
        await client.query("SELECT pg_advisory_xact_lock($1)", [SESSION_LIMIT_LOCK_KEY]);
        await client.query("DELETE FROM trustgate_sessions WHERE expires_at <= clock_timestamp()");
        if (previous) await client.query("DELETE FROM trustgate_sessions WHERE token_hash = $1", [hashToken(previous)]);
        const { rows } = await client.query(
          "SELECT count(*)::int AS active FROM trustgate_sessions"
        );
        if (rows[0].active >= limit) {
          const error = new Error("Too many active sessions.");
          error.code = "SESSION_LIMIT";
          throw error;
        }
        if (source) {
          const schema = organizationSchema(source.organization);
          const member = await client.query(`
            SELECT 1 FROM ${schema}.trustgate_accounts WHERE email = $1 AND active AND version = $2 FOR UPDATE
          `, [source.email, source.version]);
          const revoked = member.rowCount && await client.query(`
            DELETE FROM ${schema}.trustgate_sessions
            WHERE token_hash = $1 AND email = $2 AND expires_at > clock_timestamp()
          `, [hashToken(source.token), source.email]);
          if (!revoked?.rowCount) throw Object.assign(new Error("Source session changed."), { code: "ACCOUNT_CHANGED" });
          await client.query("DELETE FROM public.trustgate_session_routes WHERE token_hash = $1 AND organization = $2",
            [hashToken(source.token), source.organization]);
        }
        await client.query(`
          INSERT INTO trustgate_sessions
            (token_hash, email, role, expires_at, chat_revision, last_question)
          VALUES ($1, $2, $3, to_timestamp($4::double precision / 1000), $5, $6)
        `, [
          hashToken(token),
          session.email,
          session.role,
          session.expiresAt,
          session.chatRevision,
          session.lastQuestion ?? null
        ]);
        if (organization) {
          await client.query("DELETE FROM public.trustgate_session_routes WHERE expires_at <= clock_timestamp()");
          if (previous) {
            await client.query("DELETE FROM public.trustgate_session_routes WHERE token_hash = $1 AND organization = $2",
              [hashToken(previous), organization]);
          }
          await client.query(`
            INSERT INTO public.trustgate_session_routes (token_hash, organization, expires_at)
            VALUES ($1, $2, to_timestamp($3::double precision / 1000))
          `, [hashToken(token), organization, session.expiresAt]);
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => { discard = true; });
        throw error;
      } finally {
        client.release(discard);
      }
    },

    async get(token) {
      const { rows } = await pool.query(`
        SELECT s.email, a.role, s.expires_at, s.chat_revision,
          CASE WHEN s.role = a.role THEN s.last_question END AS last_question
          ${managed ? ", r.permissions, a.version" : ""}
        FROM trustgate_sessions s JOIN trustgate_accounts a ON a.email = s.email
        ${managed ? "JOIN trustgate_roles r ON r.name = a.role" : ""}
        WHERE s.token_hash = $1 AND s.expires_at > clock_timestamp()
          ${managed ? "AND a.active" : ""}
          ${networkFilter}
      `, [hashToken(token)]);
      return rows[0] ? sessionFromRow(rows[0]) : undefined;
    },

    async delete(token) {
      await pool.query("DELETE FROM trustgate_sessions WHERE token_hash = $1", [hashToken(token)]);
    },

    async update(token, session, expectedRevision) {
      const { rowCount } = await pool.query(`
        UPDATE trustgate_sessions
        SET role = $2, last_question = $3
        WHERE token_hash = $1 AND chat_revision = $4
          AND expires_at > clock_timestamp()
          AND EXISTS (SELECT 1 FROM trustgate_accounts a WHERE a.email = trustgate_sessions.email
            AND a.role = $2 ${networkFilter})
      `, [hashToken(token), session.role, session.lastQuestion ?? null, expectedRevision]);
      return rowCount === 1;
    },

    async reset(token) {
      const { rowCount } = await pool.query(`
        UPDATE trustgate_sessions SET chat_revision = chat_revision + 1, last_question = NULL
        WHERE token_hash = $1 AND expires_at > clock_timestamp()
      `, [hashToken(token)]);
      return rowCount === 1;
    }
  };
}
