import { createHash } from "node:crypto";
import { createPostgresPool } from "./postgres-accounts.js";

export const validOrganization = value => typeof value === "string" && /^[a-z][a-z0-9_]{0,29}$/.test(value);
export const tokenHash = token => createHash("sha256").update(token).digest("hex");

export async function createOrganizationDirectory(pool, { migrate = true } = {}) {
  if (migrate) await pool.query(`
    CREATE TABLE IF NOT EXISTS public.trustgate_organizations (
      slug TEXT PRIMARY KEY CHECK (slug ~ '^[a-z][a-z0-9_]{0,29}$'),
      name TEXT NOT NULL
    );
    INSERT INTO public.trustgate_organizations (slug, name) VALUES ('default', 'Default organization')
      ON CONFLICT DO NOTHING;
    CREATE TABLE IF NOT EXISTS public.trustgate_session_routes (
      token_hash CHAR(64) PRIMARY KEY,
      organization TEXT NOT NULL REFERENCES public.trustgate_organizations(slug),
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS trustgate_session_routes_expiry_idx
      ON public.trustgate_session_routes (expires_at);
    DELETE FROM public.trustgate_session_routes WHERE expires_at <= clock_timestamp();
  `);
  return {
    async resolve(token) {
      if (!token) return "default";
      const { rows } = await pool.query(`
        SELECT organization FROM public.trustgate_session_routes
        WHERE token_hash = $1 AND expires_at > clock_timestamp()
      `, [tokenHash(token)]);
      // Existing default sessions predate the routing table.
      return rows[0]?.organization ?? "default";
    },
    async list() {
      return (await pool.query("SELECT slug FROM public.trustgate_organizations ORDER BY slug")).rows.map(row => row.slug);
    }
  };
}

export function organizationSchema(organization) {
  if (!validOrganization(organization)) throw new Error("Invalid organization.");
  return organization === "default" ? "public" : `trustgate_org_${organization}`;
}

export function createOrganizationPool(password, organization, { env = process.env, tlsRequired = false } = {}) {
  return createPostgresPool(password, env, organizationSchema(organization), tlsRequired);
}
