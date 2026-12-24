import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { processVaultQueue } from "../src/vault-queue.js";
import { scanAndExtract } from "../src/vault-worker.js";
import { createPostgresKnowledge } from "../src/postgres-knowledge.js";
import { organizationSchema } from "../src/postgres-organizations.js";

test("ClamAV exit 0 with both OK and FOUND fails closed and skips extraction", async () => {
  const file = { filename: "synthetic.pdf", mime_type: "application/pdf", content: Buffer.from("%PDF-1.7\n") };
  let calls = 0;
  await assert.rejects(scanAndExtract(file, {
    env: {},
    async execute(command, args) {
      calls++;
      assert.equal(command, "clamscan");
      const target = args.at(-1);
      return { stdout: `${target}: OK\n${target}: Eicar-Signature FOUND\n` };
    }
  }), /Nothing was released/);
  assert.equal(calls, 1);
});

test("ClamAV exit 1 rejects without extraction and exit 2 defers pending", async () => {
  const file = { filename: "synthetic.txt", mime_type: "text/plain", content: Buffer.from("synthetic") };
  let calls = 0;
  const detected = await scanAndExtract(file, {
    env: {},
    async execute(command, args) {
      calls++;
      assert.equal(command, "clamscan");
      throw Object.assign(new Error("exit 1"), { code: 1, stdout: `${args.at(-1)}: Eicar-Test-Signature FOUND\n` });
    }
  });
  assert.deepEqual(detected, { rejected: true, text: "" });
  assert.equal(calls, 1);

  await assert.rejects(scanAndExtract(file, {
    env: {},
    async execute() {
      throw Object.assign(new Error("exit 2"), { code: 2, stdout: "ERROR: Can't open database\n" });
    }
  }), /Nothing was released/);
});

test("Document inspection BLOCK rejects without indexing; REVIEW and MANDATORY_UNAVAILABLE defer", async () => {
  for (const outcome of [
    { decision: "BLOCK", reason: "DOCUMENT_THREAT", expected: "rejected" },
    { decision: "REVIEW", reason: "MANDATORY_REVIEW", expected: "deferred" },
    { decision: "ALLOW", reason: "MANDATORY_UNAVAILABLE", expected: "deferred" }
  ]) {
    const events = [];
    const store = {
      async pending() { return [{ id: "doc-1", sha256: "a".repeat(64) }]; },
      async finishScan(_file, _text, opts) {
        events.push(["finish", opts.rejected]);
        return opts.rejected ? "rejected" : "clean";
      },
      async deferScan() {
        events.push(["defer"]);
        return true;
      }
    };
    const counts = await processVaultQueue(
      store,
      async () => ({ rejected: false, text: "synthetic document body" }),
      { orchestrator: { async inspect() { return { decision: outcome.decision, reason: outcome.reason }; } } }
    );
    assert.equal(counts[outcome.expected], 1, outcome.reason);
    if (outcome.expected === "rejected") {
      assert.deepEqual(events, [["finish", true]]);
    } else {
      assert.deepEqual(events, [["defer"]]);
    }
  }
});

test("Rejected documents never insert chunks and emit FILE_REJECTED incident", async () => {
  const statements = [];
  const knowledge = await createPostgresKnowledge({
    async query(sql, args) {
      statements.push({ sql, args });
      return { rowCount: 1, rows: [{}] };
    },
    async connect() {
      return {
        async query(sql, args) {
          statements.push({ sql, args });
          return { rowCount: 1, rows: [{}] };
        },
        release() {}
      };
    }
  }, { migrate: false });
  const status = await knowledge.finishScan(
    { id: "00000000-0000-0000-0000-000000000001", sha256: "b".repeat(64) },
    "malicious payload text",
    { rejected: true }
  );
  assert.equal(status, "rejected");
  assert.equal(statements.some(s => s.sql.includes("INSERT INTO trustgate_vault_chunks")), false);
  assert.equal(statements.some(s => s.sql.includes("INSERT INTO trustgate_incidents") && s.args?.[0] === "FILE_REJECTED"), true);
});

test("Organization schema mapping rejects invalid or injection-like tenant slugs", () => {
  assert.equal(organizationSchema("default"), "public");
  assert.equal(organizationSchema("acme_corp"), "trustgate_org_acme_corp");
  for (const invalid of ["", "public; DROP TABLE x", "../etc", "UPPER", "1abc", "a".repeat(31)]) {
    assert.throws(() => organizationSchema(invalid), /Invalid organization/);
  }
});

test("Infrastructure hardening configs enforce least privilege, TLS 1.2+, logging, and resource limits", async () => {
  const grants = await readFile(new URL("../../deploy/postgres/grants.sql", import.meta.url), "utf8");
  assert.match(grants, /REVOKE CREATE ON SCHEMA public FROM PUBLIC/i);
  assert.match(grants, /GRANT SELECT \(id, created_at\), DELETE ON %1\$I\.trustgate_chat_history TO trustgate_retention/i);
  assert.match(grants, /GRANT SELECT \(id, occurred_at\), DELETE ON %1\$I\.trustgate_audit_events TO trustgate_retention/i);

  const nginx = await readFile(new URL("../../deploy/nginx/staging.conf", import.meta.url), "utf8");
  assert.match(nginx, /server_tokens\s+off;/);
  assert.match(nginx, /ssl_protocols\s+TLSv1\.2\s+TLSv1\.3;/);
  assert.match(nginx, /Strict-Transport-Security/);
  assert.match(nginx, /X-Content-Type-Options\s+"nosniff"/);
  assert.match(nginx, /X-Frame-Options\s+"DENY"/);

  const compose = await readFile(new URL("../../docker-compose.staging.yml", import.meta.url), "utf8");
  assert.match(compose, /PGSSLMODE:\s*verify-full/);
  assert.match(compose, /no-new-privileges:true/);
  assert.match(compose, /max-size:\s*"10m"/);
  assert.match(compose, /mem_limit:/);
  assert.match(compose, /pids_limit:/);
  assert.match(compose, /clamav_signatures:\/var\/lib\/clamav:ro/);
  assert.match(compose, /internal:\s*true/);
});
