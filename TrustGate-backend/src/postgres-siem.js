import { createHash } from "node:crypto";
import { sendConnector } from "./security-connectors.js";

export async function migrateSiem(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trustgate_siem_outbox (
      event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      incident_id BIGINT NOT NULL UNIQUE REFERENCES trustgate_incidents(id),
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL,
      occurred_at TIMESTAMPTZ NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
      next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      delivered_at TIMESTAMPTZ
    );
    CREATE OR REPLACE FUNCTION trustgate_enqueue_siem() RETURNS trigger
      LANGUAGE plpgsql SET search_path FROM CURRENT AS $body$
    BEGIN
      INSERT INTO trustgate_siem_outbox (incident_id, event_type, severity, occurred_at)
        VALUES (NEW.id, NEW.type, NEW.severity, NEW.occurred_at);
      RETURN NEW;
    END
    $body$;
    DROP TRIGGER IF EXISTS trustgate_incident_siem ON trustgate_incidents;
    CREATE TRIGGER trustgate_incident_siem AFTER INSERT ON trustgate_incidents
      FOR EACH ROW EXECUTE FUNCTION trustgate_enqueue_siem();
    CREATE INDEX IF NOT EXISTS trustgate_siem_due ON trustgate_siem_outbox(next_attempt_at)
      WHERE delivered_at IS NULL AND attempts < 5;
  `);
}

export async function forwardSiemBatch(pool, organization, endpoint, options) {
  const client = await pool.connect();
  let discarded = false;
  const counts = { delivered: 0, deferred: 0 };
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(`
      SELECT event_id, event_type, severity, occurred_at, attempts FROM trustgate_siem_outbox
      WHERE delivered_at IS NULL AND attempts < 5 AND next_attempt_at <= now()
      ORDER BY next_attempt_at, event_id LIMIT 10 FOR UPDATE SKIP LOCKED
    `);
    for (const row of rows) {
      if (!["PROMPT_BLOCKED", "FILE_REJECTED", "CHAT_COOLDOWN", "THREAT_INDICATOR_MATCH"].includes(row.event_type) ||
          !["medium", "high"].includes(row.severity)) throw new Error("Invalid queued event.");
      const event = {
        schemaVersion: "1.0", eventId: row.event_id,
        tenant: createHash("sha256").update(organization).digest("hex"),
        type: row.event_type, severity: row.severity, occurredAt: new Date(row.occurred_at).toISOString()
      };
      let delivered = false;
      try {
        const response = await sendConnector(endpoint, event, options);
        await response.body?.cancel();
        delivered = true;
      } catch { /* Save retry metadata without exception text or event values. */ }
      await client.query(`
        UPDATE trustgate_siem_outbox SET attempts = attempts + 1,
          delivered_at = CASE WHEN $2 THEN now() ELSE NULL END,
          next_attempt_at = now() + make_interval(secs => LEAST(3600, 30 * power(2, attempts)::int))
        WHERE event_id = $1
      `, [row.event_id, delivered]);
      counts[delivered ? "delivered" : "deferred"]++;
    }
    await client.query("COMMIT");
    return counts;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { discarded = true; }
    throw error;
  } finally { client.release(discarded); }
}
