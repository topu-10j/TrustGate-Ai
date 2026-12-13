import { readFileSync } from "node:fs";
import { canRead } from "./policy.js";

function normalize(text) {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function buildMatcher(alias) {
  const phrase = normalize(alias);
  if (/^[a-z0-9 -]+$/.test(phrase)) {
    const words = new RegExp(`(?<![a-z0-9])${phrase}(?![a-z0-9])`, "u");
    return (text) => words.test(text);
  }
  // Bangla aliases may have suffixes, for example বাজেটটা.
  return (text) => text.includes(phrase);
}

const records = JSON.parse(readFileSync(new URL("../data/company.json", import.meta.url), "utf8"))
  .map(({ aliases, ...record }) => ({
    record: Object.freeze(record),
    matchers: aliases.map(buildMatcher)
  }));

// Use the same catalog and RBAC policy as live retrieval; never trust client IDs.
export function readableCatalogIds(role, permissions) {
  return records.filter(({ record }) => canRead(role, record.access, permissions)).map(({ record }) => record.id);
}

export function findRequestedRecords(question) {
  const text = normalize(question);
  return records
    .filter(({ matchers }) => matchers.some((matches) => matches(text)))
    .map(({ record }) => record);
}
