import { createHash } from "node:crypto";

const SESSION_LIMIT_LOCK_KEY = 54_665_084;

const schema = `
  CREATE TABLE IF NOT EXISTS trustgate_sessions (
    token_hash CHAR(64) PRIMARY KEY,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('intern', 'employee', 'admin')),
    expires_at TIMESTAMPTZ NOT NULL,
    chat_revision INTEGER NOT NULL DEFAULT 0 CHECK (chat_revision >= 0),
    last_question TEXT
  );
  CREATE INDEX IF NOT EXISTS trustgate_sessions_expiry_idx
    ON trustgate_sessions (expires_at);
  CREATE TABLE IF NOT EXISTS trustgate_login_attempts (
    bucket TEXT PRIMARY KEY CHECK (bucket = 'global'),
    window_started_at TIMESTAMPTZ NOT NULL,
    attempt_count INTEGER NOT NULL CHECK (attempt_count > 0)
  )
`;

function hashToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function sessionFromRow(row) {
  return {
    role: row.role,
    email: row.email,
    expiresAt: new Date(row.expires_at).getTime(),
    chatRevision: row.chat_revision,
    ...(row.last_question === null ? {} : { lastQuestion: row.last_question })
  };
}

export async function createPostgresSessionStore(pool) {
  await pool.query(schema);
  await pool.query("DELETE FROM trustgate_sessions WHERE expires_at <= clock_timestamp()");

  const cleanupTimer = setInterval(() => {
    void pool.query("DELETE FROM trustgate_sessions WHERE expires_at <= clock_timestamp()")
      .catch(() => console.error("Expired TrustGate session cleanup failed."));
  }, 60_000);
  cleanupTimer.unref();

  return {
    close() {
      clearInterval(cleanupTimer);
    },

    async create(token, session, limit) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock($1)", [SESSION_LIMIT_LOCK_KEY]);
        await client.query("DELETE FROM trustgate_sessions WHERE expires_at <= clock_timestamp()");
        const { rows } = await client.query(
          "SELECT count(*)::int AS active FROM trustgate_sessions"
        );
        if (rows[0].active >= limit) {
          const error = new Error("Too many active sessions.");
          error.code = "SESSION_LIMIT";
          throw error;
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
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },

    async get(token) {
      const { rows } = await pool.query(`
        SELECT email, role, expires_at, chat_revision, last_question
        FROM trustgate_sessions
        WHERE token_hash = $1 AND expires_at > clock_timestamp()
      `, [hashToken(token)]);
      return rows[0] ? sessionFromRow(rows[0]) : undefined;
    },

    async delete(token) {
      await pool.query("DELETE FROM trustgate_sessions WHERE token_hash = $1", [hashToken(token)]);
    },

    async update(token, session, expectedRevision) {
      const { rowCount } = await pool.query(`
        UPDATE trustgate_sessions
        SET chat_revision = $2, last_question = $3
        WHERE token_hash = $1 AND chat_revision = $4
          AND expires_at > clock_timestamp()
      `, [hashToken(token), session.chatRevision, session.lastQuestion ?? null, expectedRevision]);
      return rowCount === 1;
    },

    async consumeLoginAttempt(windowMs, limit) {
      const { rows } = await pool.query(`
        INSERT INTO trustgate_login_attempts (bucket, window_started_at, attempt_count)
        VALUES ('global', clock_timestamp(), 1)
        ON CONFLICT (bucket) DO UPDATE SET
          window_started_at = CASE
            WHEN trustgate_login_attempts.window_started_at <=
              clock_timestamp() - ($1::double precision * INTERVAL '1 millisecond')
            THEN clock_timestamp()
            ELSE trustgate_login_attempts.window_started_at
          END,
          attempt_count = CASE
            WHEN trustgate_login_attempts.window_started_at <=
              clock_timestamp() - ($1::double precision * INTERVAL '1 millisecond')
            THEN 1
            ELSE trustgate_login_attempts.attempt_count + 1
          END
        RETURNING attempt_count <= $2 AS allowed
      `, [windowMs, limit]);
      return rows[0]?.allowed === true;
    }
  };
}
