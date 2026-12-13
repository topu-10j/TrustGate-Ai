import { lookup } from "node:dns/promises";
import { readFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIPv4 } from "node:net";
import { Readable } from "node:stream";
import { checkServerIdentity, createSecureContext } from "node:tls";

const endpointPattern = /^(https?):\/\/(\[::1\]|[a-z0-9.-]+)(?::([1-9]\d{0,4}))?(\/[a-z0-9._~/-]*)?$/i;
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const keyPattern = /^[!-~]{32,512}$/;
const configurationError = message => Object.assign(new Error(message), { code: "MODEL_ENDPOINT_CONFIG" });
const invalidEndpoint = () => configurationError("Invalid security model endpoint or version.");

function privateAddress(address) {
  if (!isIPv4(address)) return false;
  const [first, second] = address.split(".").map(Number);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
}

export function modelEndpoint(config, requireAuthentication) {
  const match = typeof config.url === "string" && config.url.length <= 1024 && endpointPattern.exec(config.url);
  if (!match || (match[3] && Number(match[3]) > 65535) || /[\r\n]/.test(config.url)) throw invalidEndpoint();
  const endpoint = new URL(config.url);
  const hostname = match[2].toLowerCase();
  if (endpoint.hostname !== hostname || (match[4] && endpoint.pathname !== match[4])) throw invalidEndpoint();
  const loopback = hostname === "127.0.0.1" || hostname === "[::1]";
  const secure = endpoint.protocol === "https:";
  if (config.privateIps !== undefined && typeof config.privateIps !== "string") throw invalidEndpoint();
  const addresses = config.privateIps?.split(",").map(item => item.trim()) ?? [];
  if (loopback && addresses.length) throw invalidEndpoint();
  if (!loopback) {
    const validHost = isIPv4(hostname) ? addresses.includes(hostname)
      : hostname.length <= 253 && hostname.split(".").every(label => dnsLabel.test(label));
    if (!secure || !validHost || !addresses.length || addresses.length > 16 ||
        addresses.some(address => !privateAddress(address))) throw invalidEndpoint();
  }

  let secureContext;
  if (config.caFile !== undefined) {
    if (!secure) throw invalidEndpoint();
    try {
      const ca = readFileSync(config.caFile, "utf8");
      if (!ca.includes("-----BEGIN CERTIFICATE-----")) throw invalidEndpoint();
      secureContext = createSecureContext({ ca, minVersion: "TLSv1.2" });
    } catch {
      throw configurationError("Invalid security model TLS configuration.");
    }
  }
  return {
    endpoint, hostname: hostname === "[::1]" ? "::1" : hostname, loopback, secure, secureContext,
    addresses: new Set(addresses), needsKey: requireAuthentication || !loopback,
    apiKey: config.apiKey, apiKeyFile: config.apiKeyFile
  };
}

async function modelKey(adapter, signal) {
  let key = adapter.apiKey;
  if (adapter.apiKeyFile !== undefined) {
    if (key !== undefined) throw new Error("Model authentication unavailable.");
    const file = await open(adapter.apiKeyFile);
    try {
      const bytes = Buffer.alloc(515);
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
      key = bytes.subarray(0, bytesRead).toString("latin1").replace(/\r?\n$/, "");
    } finally {
      await file.close();
    }
  }
  signal.throwIfAborted();
  if (key === undefined && !adapter.needsKey) return undefined;
  if (typeof key !== "string" || !keyPattern.test(key) || /[\r\n]/.test(key)) throw new Error("Model authentication unavailable.");
  return key;
}

export async function postModel(adapter, body, signal, {
  resolveHost = lookup, request = adapter.secure ? httpsRequest : httpRequest, fetchImpl
} = {}) {
  const key = await modelKey(adapter, signal);
  const headers = { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) };
  if (key !== undefined) headers["X-API-Key"] = key;
  // Preserve the in-process loopback fixture hook used by the orchestrator tests.
  if (adapter.loopback && fetchImpl) {
    return fetchImpl(adapter.endpoint.href, { method: "POST", headers, redirect: "error", signal, body });
  }

  let address = adapter.hostname;
  if (!adapter.loopback && !isIPv4(address)) {
    const results = await resolveHost(adapter.hostname, { all: true });
    if (!results.length || results.some(item => item.family !== 4 || !adapter.addresses.has(item.address))) {
      throw new Error("Model destination unavailable.");
    }
    address = results[0].address;
  }
  signal.throwIfAborted();
  // Connect directly to the validated literal. Use the approved name only for Host, SNI and certificate identity.
  const options = {
    hostname: address, port: adapter.endpoint.port || (adapter.secure ? 443 : 80),
    path: adapter.endpoint.pathname, method: "POST", agent: false, signal,
    headers: { ...headers, Host: adapter.endpoint.host },
    ...(adapter.secure && { rejectUnauthorized: true, minVersion: "TLSv1.2", secureContext: adapter.secureContext,
      checkServerIdentity: (_name, certificate) => checkServerIdentity(adapter.hostname, certificate),
      ...(!isIPv4(adapter.hostname) && adapter.hostname !== "::1" && { servername: adapter.hostname }) })
  };
  return new Promise((resolve, reject) => {
    const req = request(options, message => {
      resolve({ ok: message.statusCode >= 200 && message.statusCode < 300,
        headers: { get: name => message.headersDistinct[name]?.join(", ") ?? null },
        body: Readable.toWeb(message, { strategy: { highWaterMark: message.readableHighWaterMark, size: chunk => chunk.byteLength } }) });
    });
    req.once("error", reject);
    req.end(body);
  });
}
