import { randomUUID } from "node:crypto";
import { canRead } from "./policy.js";
import { allDocumentScopesMatch } from "./document-scopes.js";

const tiers = ["public", "employee", "confidential"];
const modes = new Set(["general", "enterprise"]);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

// Only clean, unchanged, scanner-approved text may enter persistent history.
// Detection coverage is limited; this is not proof that text has no secrets.
export function historyContent(original, scan) {
  if (typeof original !== "string" || !original.trim() || original.length > 1000 || original.includes("\0") ||
      scan?.decision !== "ALLOW" || !Array.isArray(scan.threats) || scan.threats.length !== 0 ||
      scan.masked_prompt !== original) return null;
  return original;
}

function validateOwner(email, role, mode) {
  if (typeof email !== "string" || !email || !/^[a-z][a-z0-9_-]{0,31}$/.test(role) || !modes.has(mode)) {
    throw new Error("Invalid history owner or mode.");
  }
}

function sourceIds(ids, pattern) {
  if (!Array.isArray(ids) || ids.length > 16 || ids.some(id => typeof id !== "string" || !pattern.test(id))) {
    throw new Error("Invalid history source IDs.");
  }
  return [...new Set(ids)];
}
const catalogId = /^[a-z0-9][a-z0-9-]{0,79}$/;

// SQL expressions below are fixed internal literals, never request data.
// $3 is always the authenticated account email.
function sourcesAllowed(vaultIds, catalogIds, catalogAllowed, tierAllowed) {
  return `
    ${catalogIds} <@ ${catalogAllowed}::text[]
    AND NOT EXISTS (
      SELECT 1 FROM unnest(${vaultIds}) AS ref(id)
      WHERE NOT EXISTS (
        SELECT 1 FROM trustgate_vault_documents d
        WHERE d.id = ref.id AND d.scan_status = 'clean' AND d.archived_at IS NULL
          AND d.access_level = ANY(${tierAllowed}::text[])
          AND ${allDocumentScopesMatch("d", "$3")}
      )
    )`;
}

export async function createPostgresChatHistory(pool, { migrate = true } = {}) {
  if (migrate) await pool.query(`
    CREATE TABLE IF NOT EXISTS trustgate_chat_history (
      id UUID PRIMARY KEY,
      email TEXT NOT NULL REFERENCES trustgate_accounts(email) ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK (mode IN ('general', 'enterprise')),
      role_at_write TEXT NOT NULL CHECK (role_at_write IN ('intern', 'employee', 'admin')),
      question TEXT NOT NULL CHECK (length(question) BETWEEN 1 AND 1000),
      answer TEXT NOT NULL CHECK (length(answer) BETWEEN 1 AND 1000),
      vault_ids UUID[] NOT NULL DEFAULT '{}',
      catalog_ids TEXT[] NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (cardinality(vault_ids) <= 16 AND cardinality(catalog_ids) <= 16),
      CHECK (mode <> 'general' OR (cardinality(vault_ids) = 0 AND cardinality(catalog_ids) = 0))
    );
    CREATE INDEX IF NOT EXISTS trustgate_chat_history_owner_mode_idx
      ON trustgate_chat_history (email, mode, created_at DESC, id DESC);
  `);

  return {
    // The caller must supply text passed through historyContent and the exact
    // sources used for this answer. Never accept these fields from the browser.
    async save({ email, role, mode, question, answer, vaultIds = [], catalogIds = [], allowedCatalogIds = [], permissions }) {
      validateOwner(email, role, mode);
      for (const value of [question, answer]) {
        if (typeof value !== "string" || !value.trim() || value.length > 1000 || value.includes("\0")) {
          throw new Error("Invalid history text.");
        }
      }
      const docs = sourceIds(vaultIds, uuid);
      const catalog = sourceIds(catalogIds, catalogId);
      const allowedCatalog = sourceIds(allowedCatalogIds, catalogId);
      if (mode === "general" && (docs.length || catalog.length)) throw new Error("General history cannot cite company sources.");
      const allowedTiers = tiers.filter(tier => canRead(role, tier, permissions));
      const { rows } = await pool.query(`
        INSERT INTO trustgate_chat_history (id, role_at_write, email, mode, question, answer, vault_ids, catalog_ids)
        SELECT $1::uuid, $2, a.email, $4, $5, $6, $7::uuid[], $8::text[]
        FROM trustgate_accounts a
        WHERE a.email = $3 AND a.role = $2
          AND ${sourcesAllowed("$7::uuid[]", "$8::text[]", "$9", "$10")}
        RETURNING id
      `, [randomUUID(), role, email, mode, question, answer, docs, catalog, allowedCatalog, allowedTiers]);
      return rows[0]?.id ?? null;
    },

    // Re-check current account role, catalog authorization and every Vault
    // source. Hide the entire turn if any contributing source is no longer readable.
    async list({ email, role, mode, allowedCatalogIds = [], permissions }) {
      validateOwner(email, role, mode);
      const allowedCatalog = sourceIds(allowedCatalogIds, catalogId);
      const allowedTiers = tiers.filter(tier => canRead(role, tier, permissions));
      const { rows } = await pool.query(`
        SELECT h.id, h.mode, h.question, h.answer, h.vault_ids, h.catalog_ids, h.created_at
        FROM trustgate_chat_history h
        JOIN trustgate_accounts a ON a.email = h.email
        WHERE h.mode = $1 AND a.role = $2 AND h.email = $3
          AND (h.mode = 'general' OR h.role_at_write = a.role)
          AND ${sourcesAllowed("h.vault_ids", "h.catalog_ids", "$4", "$5")}
        ORDER BY h.created_at DESC, h.id DESC LIMIT 100
      `, [mode, role, email, allowedCatalog, allowedTiers]);
      return rows.map(row => ({
        id: row.id, mode: row.mode, question: row.question, answer: row.answer,
        sourceIds: [...row.vault_ids, ...row.catalog_ids],
        createdAt: new Date(row.created_at).toISOString()
      }));
    },

    // Owner-only deletion. Unknown and other users' IDs return the same result.
    async remove(email, id) {
      if (typeof email !== "string" || !email || typeof id !== "string" || !uuid.test(id)) return false;
      const result = await pool.query(
        "DELETE FROM trustgate_chat_history WHERE email = $1 AND id = $2::uuid", [email, id]
      );
      return result.rowCount === 1;
    }
  };
}
