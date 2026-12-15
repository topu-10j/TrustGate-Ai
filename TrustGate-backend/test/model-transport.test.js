import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { configuredModelOrchestrator, createModelOrchestrator } from "../src/model-orchestrator.js";
import { modelEndpoint, postModel } from "../src/model-transport.js";
import { processVaultQueue } from "../src/vault-queue.js";
import { listenForFetch } from "../test-support/http-server.js";

const key = "fixture-dlp-key-".padEnd(40, "x");
const anotherKey = "fixture-document-key-".padEnd(40, "y");
const version = "fixture-v1";
const synthetic = { text: "Synthetic agenda" };
const config = { url: "https://dlp.model.internal:8443/predict/dlp", privateIps: "172.28.0.10,172.28.0.11", apiKey: key };
const signal = () => AbortSignal.timeout(1000);

function listenForModel(t, handler) {
  return listenForFetch(t, createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") return res.writeHead(200).end();
    return handler(req, res);
  }));
}

async function modelRequest(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  return JSON.parse(body);
}

function reply(res, req, extra = {}) {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ schema_version: "1.0", request_id: req.request_id, model_id: req.model_id,
    model_version: version, findings: [], risk_score: 0, latency_ms: 1, ...extra }));
}

test("the Docker request connects to a validated literal and verifies the approved service identity", async () => {
  const payload = JSON.stringify(synthetic);
  let lookups = 0;
  const response = await postModel(modelEndpoint(config), payload, signal(), {
    async resolveHost(host, options) {
      lookups++;
      assert.equal(host, "dlp.model.internal");
      assert.deepEqual(options, { all: true });
      return [{ address: "172.28.0.11", family: 4 }];
    },
    request(options, onResponse) {
      assert.equal(options.hostname, "172.28.0.11");
      assert.equal(options.port, "8443");
      assert.equal(options.path, "/predict/dlp");
      assert.equal(options.headers.Host, "dlp.model.internal:8443");
      assert.equal(options.headers["X-API-Key"], key);
      assert.equal(options.servername, "dlp.model.internal");
      assert.equal(options.minVersion, "TLSv1.2");
      assert.equal(options.rejectUnauthorized, true);
      assert.equal(options.agent, false);
      assert.equal(options.checkServerIdentity("172.28.0.11", { subjectaltname: "DNS:dlp.model.internal" }), undefined);
      assert.equal(options.checkServerIdentity("172.28.0.11", { subjectaltname: "DNS:wrong.internal" }).code,
        "ERR_TLS_CERT_ALTNAME_INVALID");
      return Object.assign(new EventEmitter(), {
        end(body) {
          assert.equal(body, payload);
          onResponse(Object.assign(Readable.from([Buffer.from("{}")], { objectMode: false }),
            { statusCode: 200, headersDistinct: { "content-type": ["application/json"] } }));
        }
      });
    }
  });
  assert.equal(lookups, 1);
  assert.equal(response.ok, true);
  await response.body.cancel();
});

test("only approved addresses can be connected and DNS rebinding cannot change the connection", async () => {
  for (const [url, privateIps] of [
    ["http://dlp.model.internal:8443/predict", config.privateIps],
    ["https://unapproved.model.internal/predict", undefined],
    ["https://169.254.169.254/predict", "169.254.169.254"],
    ["https://192.168.2.9/predict", "192.168.2.8"],
    ["https://metadata.google.internal/predict", "169.254.169.254"],
    ["https://dlp.model.internal:65536/predict", config.privateIps],
    ["https://dlp.model.internal:0/predict", config.privateIps],
    ["https://dlp.model.internal/predict?credential=no", config.privateIps],
    ["https://dlp.model.internal/predict#fragment", config.privateIps],
    ["https://dlp.model.internal@outside.test/predict", config.privateIps],
    ["https://dlp.model.internal/a/../predict", config.privateIps],
    ["http://127.1/predict", undefined],
    ["http://2130706433/predict", undefined],
    ["https://[::ffff:169.254.169.254]/predict", config.privateIps]
  ]) {
    assert.throws(() => modelEndpoint({ url, privateIps }), { code: "MODEL_ENDPOINT_CONFIG" });
  }

  const adapter = modelEndpoint(config);
  for (const disallowed of [{ address: "169.254.169.254", family: 4 }, { address: "127.0.0.1", family: 4 },
    { address: "172.28.0.99", family: 4 }, { address: "8.8.8.8", family: 4 }, { address: "::1", family: 6 }]) {
    await assert.rejects(postModel(adapter, "{}", signal(), {
      async resolveHost() { return [{ address: "172.28.0.10", family: 4 }, disallowed]; },
      request() { assert.fail("Mixed DNS results must never open a connection"); }
    }), /destination unavailable/);
  }
  await assert.rejects(postModel(modelEndpoint({ ...config, apiKey: undefined }), "{}", signal(), {
    async resolveHost() { assert.fail("Missing required credential must fail before DNS"); }
  }), /authentication unavailable/);
});

test("literal loopback works and native redirects never forward keys or bodies", async t => {
  let received = 0;
  const target = await listenForModel(t, (_req, res) => {
    received++;
    res.writeHead(500).end();
  });
  const model = await listenForModel(t, async (req, res) => {
    const body = await modelRequest(req);
    if (req.url === "/predict") {
      assert.equal(req.headers["x-api-key"], undefined);
      reply(res, body);
      return;
    }
    assert.equal(req.headers["x-api-key"], key);
    res.writeHead(307, { Location: target + "/predict" }).end();
  });
  const local = createModelOrchestrator({ endpoints: { dlp: { url: model + "/predict", version } } });
  assert.equal((await local.inspect("input", synthetic)).models.find(item => item.modelId === "dlp").status, "ok");
  const locked = createModelOrchestrator({ endpoints: { dlp: { url: model + "/redirect", version, apiKey: key } } });
  const result = await locked.inspect("input", synthetic);
  assert.equal(result.reason, "MANDATORY_UNAVAILABLE");
  assert.equal(received, 0);
  assert(!JSON.stringify(result).includes(key));
  assert(!JSON.stringify(await locked.health()).includes(target));
});

test("production credentials are per service, reread after rotation, and never exposed by health or policy", async t => {
  const directory = await mkdtemp(join(tmpdir(), "trustgate-model-keys-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const keyFile = join(directory, "dlp-key");
  let expected = key;
  const seen = [];
  const model = await listenForModel(t, async (req, res) => {
    const body = await modelRequest(req);
    const actual = req.headers["x-api-key"];
    seen.push([body.model_id, actual]);
    if (actual !== (body.model_id === "dlp" ? expected : anotherKey)) {
      return res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ diagnostic: actual }));
    }
    return reply(res, body);
  });
  const env = { TRUSTGATE_COMBINED_AI: "1", TRUSTGATE_MODEL_DLP_URL: model + "/dlp", TRUSTGATE_MODEL_DLP_VERSION: version,
    TRUSTGATE_MODEL_DLP_API_KEY_FILE: keyFile, TRUSTGATE_MODEL_DOCUMENT_RAG_URL: model + "/document",
    TRUSTGATE_MODEL_DOCUMENT_RAG_VERSION: version, TRUSTGATE_MODEL_DOCUMENT_RAG_API_KEY: anotherKey };
  const backend = configuredModelOrchestrator(env, { required: true });
  const worker = configuredModelOrchestrator(env, { required: true });
  assert.deepEqual(backend.configuration(), worker.configuration());
  assert.equal((await backend.inspect("retrieval", synthetic)).reason, "MANDATORY_UNAVAILABLE");
  assert.deepEqual(seen, [["document_rag", anotherKey]]);

  await writeFile(keyFile, key + "\r\n");
  const first = await backend.inspect("retrieval", synthetic);
  assert(first.models.filter(item => item.mandatory).every(item => item.status === "ok"));
  assert.deepEqual(seen.slice(-2).sort(), [["dlp", key], ["document_rag", anotherKey]]);
  expected = key + "rotated";
  await writeFile(keyFile, expected + "\n");
  assert.deepEqual((await worker.health()).filter(item => item.mandatory).map(item => item.status), ["ready", "ready"]);
  assert((await backend.health()).filter(item => item.mandatory).every(item => item.status === "ready"));

  for (const bad of [undefined, "too-short", `${key}\ninvalid`, key + "wrong"]) {
    const wrong = configuredModelOrchestrator({ ...env, TRUSTGATE_MODEL_DLP_API_KEY_FILE: undefined,
      TRUSTGATE_MODEL_DLP_API_KEY: bad }, { required: true });
    const count = seen.length;
    const result = await wrong.inspect("input", synthetic);
    assert.equal(result.reason, "MANDATORY_UNAVAILABLE");
    assert.equal(seen.length - count, bad === key + "wrong" ? 1 : 0);
    for (const sensitive of [key, anotherKey, keyFile, model]) {
      assert(!JSON.stringify(result).includes(sensitive));
      assert(!JSON.stringify(wrong.configuration()).includes(sensitive));
    }
  }
  const conflicting = configuredModelOrchestrator({ ...env, TRUSTGATE_MODEL_DLP_API_KEY: key }, { required: true });
  assert.equal((await conflicting.inspect("input", synthetic)).reason, "MANDATORY_UNAVAILABLE");

  expected = key + "different";
  const counts = await processVaultQueue({
    async pending() { return [{ id: "pending" }]; },
    async deferScan() { return true; },
    async finishScan() { assert.fail("Credential rejection must prevent indexing"); }
  }, async () => ({ text: synthetic.text, rejected: false }), { orchestrator: worker });
  assert.equal(counts.deferred, 1);
});
