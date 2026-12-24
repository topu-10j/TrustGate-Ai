import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { createGeminiGeneralProvider } from "./gemini-answer.js";
import { createOpenAIProviders } from "./openai-answer.js";

function readSecret(path) {
  let file;
  try {
    file = openSync(path, "r");
    if (!fstatSync(file).isFile()) throw new Error();
    const bytes = Buffer.alloc(513);
    const count = readSync(file, bytes);
    if (count > 512) throw new Error();
    return bytes.toString("utf8", 0, count).replace(/\r?\n$/, "");
  } catch {
    throw new Error("Could not read the General Chat key file.");
  } finally {
    if (file !== undefined) closeSync(file);
  }
}

export function configuredGeneralChatProvider(env, { integrated, legacyProvider, fetchImpl } = {}) {
  const provider = env.TRUSTGATE_GENERAL_CHAT_PROVIDER;
  if (provider === undefined || provider === "") return undefined;
  if (provider !== "gemini" && provider !== "openai") {
    throw new Error("TRUSTGATE_GENERAL_CHAT_PROVIDER must be gemini or openai.");
  }
  if (!integrated || legacyProvider) {
    throw new Error("The dedicated General Chat provider requires integrated mode and cannot be combined with provider CLI flags.");
  }
  const key = env.TRUSTGATE_GENERAL_CHAT_API_KEY;
  const file = env.TRUSTGATE_GENERAL_CHAT_API_KEY_FILE;
  if (Boolean(key) === Boolean(file)) {
    throw new Error("Set exactly one General Chat API key or key file.");
  }
  const apiKey = file ? readSecret(file) : key;
  if (!/^[\x21-\x7e]{1,512}$/.test(apiKey)) throw new Error("Invalid General Chat API key format.");
  const config = { apiKey, model: env.TRUSTGATE_GENERAL_CHAT_MODEL || undefined, fetchImpl };
  return provider === "gemini" ? createGeminiGeneralProvider(config) : createOpenAIProviders(config).generateGeneral;
}
