import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const period = 30_000;
const windowMs = 300_000;
const hashCode = code => createHash("sha256").update(code).digest("hex");

export function base32(bytes) {
  let bits = 0, value = 0, result = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += alphabet[(value >>> bits) & 31];
    }
  }
  return bits ? result + alphabet[(value << (5 - bits)) & 31] : result;
}

export function totp(secret, counter, digits = 6) {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(bytes).digest();
  return String((mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff) % (10 ** digits)).padStart(digits, "0");
}

function matchingStep(secret, otp, previous, time) {
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) return null;
  const step = Math.floor(time / period);
  for (const candidate of [step + 1, step, step - 1]) {
    if (candidate >= 0 && candidate > previous &&
        timingSafeEqual(Buffer.from(totp(secret, candidate)), Buffer.from(otp))) return candidate;
  }
  return null;
}

export async function createPostgresMfa(pool, {
  organization = "default", key = process.env.TRUSTGATE_MFA_KEY, keyFile = process.env.TRUSTGATE_MFA_KEY_FILE, now = Date.now, migrate = true
} = {}) {
  if (keyFile) {
    try {
      if (key !== undefined) throw new Error();
      key = readFileSync(keyFile, "utf8").trim();
    } catch {
      throw Object.assign(new Error("Provide one readable MFA key file or TRUSTGATE_MFA_KEY."), { code: "INVALID_MFA_KEY" });
    }
  }
  const encryptionKey = key === undefined ? null : Buffer.from(key, "base64");
  if (encryptionKey && (encryptionKey.length !== 32 || encryptionKey.toString("base64") !== key)) {
    throw Object.assign(new Error("TRUSTGATE_MFA_KEY must contain a base64-encoded 32-byte key."), { code: "INVALID_MFA_KEY" });
  }
  if (migrate) await pool.query(`
    CREATE TABLE IF NOT EXISTS trustgate_mfa (
      email TEXT PRIMARY KEY REFERENCES trustgate_accounts(email) ON DELETE CASCADE,
      enabled_secret TEXT, pending_secret TEXT, pending_until BIGINT,
      last_step BIGINT NOT NULL DEFAULT -1,
      recovery_hashes TEXT[] NOT NULL DEFAULT '{}',
      attempts INTEGER NOT NULL DEFAULT 0, window_start BIGINT NOT NULL DEFAULT 0
    )
  `);

  function cipherContext(email) { return Buffer.from(JSON.stringify([organization, email])); }
  function encrypt(email, secret) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
    cipher.setAAD(cipherContext(email));
    const content = Buffer.concat([cipher.update(secret), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), content]).toString("base64");
  }
  function decrypt(email, encrypted) {
    const data = Buffer.from(encrypted, "base64");
    const cipher = createDecipheriv("aes-256-gcm", encryptionKey, data.subarray(0, 12));
    cipher.setAAD(cipherContext(email));
    cipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]);
  }

  async function transaction(account, work) {
    const client = await pool.connect();
    let discard = false;
    try {
      await client.query("BEGIN");
      const { rowCount } = await client.query(
        "SELECT 1 FROM trustgate_accounts WHERE email = $1 AND active AND version = $2 FOR UPDATE",
        [account.email, account.version]
      );
      const result = rowCount ? await work(client, account.email) : { status: "invalid" };
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => { discard = true; });
      throw error;
    } finally {
      client.release(discard);
    }
  }
  async function revoke(client, email) {
    await client.query("UPDATE trustgate_accounts SET version = version + 1 WHERE email = $1", [email]);
    await client.query("DELETE FROM trustgate_sessions WHERE email = $1", [email]);
  }

  return {
    async status(email) {
      const { rows: [row] } = await pool.query(`
        SELECT enabled_secret IS NOT NULL AS enabled,
          pending_secret IS NOT NULL AND pending_until > $2 AS pending,
          cardinality(recovery_hashes) AS remaining FROM trustgate_mfa WHERE email = $1
      `, [email, now()]);
      return { enabled: row?.enabled === true, enrollmentPending: row?.pending === true,
        recoveryCodesRemaining: row?.enabled === true ? row.remaining : 0 };
    },
    start(account) {
      if (!encryptionKey) return { status: "unavailable" };
      return transaction(account, async (client, email) => {
        const secret = randomBytes(20);
        const { rowCount } = await client.query(`
          INSERT INTO trustgate_mfa (email, pending_secret, pending_until) VALUES ($1, $2, $3)
          ON CONFLICT (email) DO UPDATE SET pending_secret = EXCLUDED.pending_secret, pending_until = EXCLUDED.pending_until
          WHERE trustgate_mfa.enabled_secret IS NULL
        `, [email, encrypt(email, secret), now() + 600_000]);
        if (!rowCount) return { status: "conflict" };
        const encoded = base32(secret);
        const issuer = "TrustGate AI";
        const label = encodeURIComponent(`${issuer}:${organization}/${email}`);
        return { status: "ok", secret: encoded,
          uri: `otpauth://totp/${label}?${new URLSearchParams({ secret: encoded, issuer, algorithm: "SHA1", digits: "6", period: "30" })}` };
      });
    },
    verify(account, { otp, recoveryCode } = {}, action = "login") {
      return transaction(account, async (client, email) => {
        const { rows: [row] } = await client.query("SELECT * FROM trustgate_mfa WHERE email = $1 FOR UPDATE", [email]);
        const time = now();
        const confirming = action === "confirm";
        const regenerating = action === "regenerate";
        if (!confirming && !row?.enabled_secret) return { status: action === "login" ? "ok" : "invalid" };
        if (!encryptionKey) return { status: "unavailable" };
        const secret = confirming ? row?.pending_secret : row.enabled_secret;
        if (!secret || (confirming && (row.enabled_secret || Number(row.pending_until) <= time))) return { status: "invalid" };
        if (otp === undefined && recoveryCode === undefined) return { status: "required" };
        const sameWindow = time - Number(row.window_start) < windowMs;
        if (sameWindow && row.attempts >= 5) return { status: "limited" };
        const codeHash = !confirming && !regenerating && typeof recoveryCode === "string" && /^[a-f0-9]{32}$/.test(recoveryCode)
          ? hashCode(recoveryCode) : null;
        const recovery = codeHash && row.recovery_hashes.includes(codeHash);
        const step = recovery ? null : matchingStep(decrypt(email, secret), otp, Number(row.last_step), time);
        if (!recovery && step === null) {
          await client.query("UPDATE trustgate_mfa SET attempts = $2, window_start = $3 WHERE email = $1",
            [email, sameWindow ? row.attempts + 1 : 1, sameWindow ? row.window_start : time]);
          return { status: "invalid" };
        }
        if (confirming) {
          const recoveryCodes = Array.from({ length: 10 }, () => randomBytes(16).toString("hex"));
          await client.query(`
            UPDATE trustgate_mfa SET enabled_secret = pending_secret, pending_secret = NULL,
              pending_until = NULL, recovery_hashes = $2, last_step = $3, attempts = 0 WHERE email = $1
          `, [email, recoveryCodes.map(hashCode), step]);
          await revoke(client, email);
          return { status: "ok", recoveryCodes };
        }
        if (regenerating) {
          const recoveryCodes = Array.from({ length: 10 }, () => randomBytes(16).toString("hex"));
          await client.query(`
            UPDATE trustgate_mfa SET recovery_hashes = $2, last_step = $3, attempts = 0 WHERE email = $1
          `, [email, recoveryCodes.map(hashCode), step]);
          await revoke(client, email);
          return { status: "ok", recoveryCodes };
        }
        if (action === "disable") {
          await client.query("DELETE FROM trustgate_mfa WHERE email = $1", [email]);
          await revoke(client, email);
        } else {
          await client.query(`
            UPDATE trustgate_mfa SET last_step = COALESCE($2, last_step),
              recovery_hashes = array_remove(recovery_hashes, $3), attempts = 0 WHERE email = $1
          `, [email, step, recovery ? codeHash : null]);
        }
        return { status: "ok" };
      });
    }
  };
}
