const fields = ["requests_5m", "failed_logins_5m", "denied_requests_5m", "documents_accessed_5m"];
const minute = "floor(extract(epoch FROM clock_timestamp()) / 60)::bigint";

export async function createModelActivity(pool, { migrate = false } = {}) {
  if (migrate) await pool.query(`
    CREATE TABLE IF NOT EXISTS trustgate_model_activity (
      email TEXT NOT NULL REFERENCES trustgate_accounts(email) ON DELETE CASCADE,
      slot SMALLINT NOT NULL CHECK (slot BETWEEN 0 AND 4),
      minute BIGINT NOT NULL,
      requests_5m BIGINT NOT NULL DEFAULT 0,
      failed_logins_5m BIGINT NOT NULL DEFAULT 0,
      denied_requests_5m BIGINT NOT NULL DEFAULT 0,
      documents_accessed_5m BIGINT NOT NULL DEFAULT 0,
      PRIMARY KEY (email, slot)
    )
  `);
  return {
    async record(email, field, amount = 1) {
      if (!fields.includes(field) || !Number.isInteger(amount) || amount < 1 || amount > 100) throw new Error("Invalid activity");
      await pool.query(`
        WITH tick AS (SELECT ${minute} AS minute)
        INSERT INTO trustgate_model_activity AS a (email, slot, minute, ${fields.join(", ")})
        SELECT email, (tick.minute % 5)::smallint, tick.minute, ${fields.map(name => name === field ? "$2::bigint" : "0").join(", ")}
        FROM trustgate_accounts CROSS JOIN tick WHERE email = $1 AND active
        ON CONFLICT (email, slot) DO UPDATE SET minute = EXCLUDED.minute,
          ${fields.map(name => `${name} = CASE WHEN a.minute = EXCLUDED.minute THEN a.${name} ELSE 0 END + EXCLUDED.${name}`).join(", ")}
        WHERE a.minute <= EXCLUDED.minute
      `, [email, amount]);
    },
    async features(email) {
      const { rows: [row] } = await pool.query(`
        SELECT ${fields.map(field => `COALESCE(sum(${field}), 0)::text AS ${field}`).join(", ")}
        FROM trustgate_model_activity WHERE email = $1 AND minute BETWEEN ${minute} - 4 AND ${minute}
      `, [email]);
      return Object.fromEntries(fields.map(field => [field, Number(row[field])]));
    }
  };
}
