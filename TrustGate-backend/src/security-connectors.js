import { modelEndpoint, postModel } from "./model-transport.js";

export function connector(env, prefix) {
  const url = env[prefix + "_URL"];
  if (!url) return undefined;
  if (!env[prefix + "_API_KEY_FILE"] || env[prefix + "_API_KEY"]) {
    throw new Error("Security connector requires a mounted API key file.");
  }
  return modelEndpoint({
    url, privateIps: env[prefix + "_PRIVATE_IPS"], caFile: env[prefix + "_CA_FILE"],
    apiKeyFile: env[prefix + "_API_KEY_FILE"]
  }, true);
}

export async function sendConnector(endpoint, payload, { fetchImpl } = {}) {
  const signal = AbortSignal.timeout(3000);
  const response = await postModel(endpoint, JSON.stringify(payload), signal, { fetchImpl });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Security connector unavailable.");
  }
  return response;
}

async function boundedJson(response) {
  if (!response.body || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Invalid intelligence response.");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16384) throw new Error("Intelligence response too large.");
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createIndicatorLookup(endpoint, options) {
  return async value => {
    const body = await boundedJson(await sendConnector(endpoint, { value }, options));
    if (typeof body?.matched !== "boolean" || !["url", "domain", "ip"].includes(body.indicator_type) ||
        (body.matched && (!Number.isFinite(body.confidence) || body.confidence < 0 || body.confidence > 1))) {
      throw new Error("Invalid intelligence response.");
    }
    // Only allowlisted metadata crosses into application logs and events.
    return { matched: body.matched, indicatorType: body.indicator_type,
      ...(body.matched ? { confidence: body.confidence } : {}) };
  };
}

export function validIndicator(value) {
  if (typeof value !== "string" || value.length < 1 || value.length > 2048 ||
      /[\s\u0000-\u001f\u007f]/u.test(value)) return false;
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      return Boolean(url.hostname) && !url.username && !url.password;
    } catch { return false; }
  }
  if (/^\d+(?:\.\d+){3}$/.test(value)) return value.split(".").every(part => Number(part) <= 255);
  return /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(value);
}
