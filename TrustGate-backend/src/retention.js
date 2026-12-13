const DEFAULTS = { chatDays: 30, auditDays: 90 };
const tables = {
  history: { table: "trustgate_chat_history", timestamp: "created_at", days: "chatDays" },
  audit: { table: "trustgate_audit_events", timestamp: "occurred_at", days: "auditDays" }
};

export function retentionPolicy(env = process.env) {
  const days = (name, fallback) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d{1,4}$/.test(value) || Number(value) < 1 || Number(value) > 3650) {
      throw new Error("Retention days must be between 1 and 3650.");
    }
    return Number(value);
  };
  return {
    chatDays: days("TRUSTGATE_CHAT_RETENTION_DAYS", DEFAULTS.chatDays),
    auditDays: days("TRUSTGATE_AUDIT_RETENTION_DAYS", DEFAULTS.auditDays)
  };
}

// The caller supplies a pool scoped to exactly one registered tenant.
export async function runRetention(pool, policy, { dryRun = true, batches = 100 } = {}) {
  const result = {};
  for (const [kind, { table, timestamp, days }] of Object.entries(tables)) {
    const args = [policy[days]];
    const cutoff = `${timestamp} < statement_timestamp() - ($1::int * interval '24 hours')`;
    if (dryRun) {
      const { rows } = await pool.query(`SELECT count(*)::text AS count FROM ${table} WHERE ${cutoff}`, args);
      result[kind] = { eligible: rows[0].count };
      continue;
    }
    let deleted = 0;
    let morePending = true;
    for (let i = 0; i < batches; i++) {
      const { rowCount } = await pool.query(`
        WITH expired AS (
          SELECT id FROM ${table} WHERE ${cutoff}
          ORDER BY ${timestamp}, id LIMIT 500
        )
        DELETE FROM ${table} target USING expired WHERE target.id = expired.id
      `, args);
      deleted += rowCount;
      if (rowCount < 500) {
        morePending = false;
        break;
      }
    }
    result[kind] = { deleted, batchLimitReached: morePending };
  }
  return result;
}
