import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { localAccountsPath, makeLocalAccount } from "../src/local-accounts.js";
import { configuredPasswordPolicy, passwordPolicyMessage, validNewPassword } from "../src/password-policy.js";
import { withPasswordPrompt } from "../src/password-prompt.js";

const roles = ["intern", "employee", "admin"];
function generatedPassword() { return randomBytes(18).toString("base64url"); }

async function collectCredentials(passwordPolicy) {
  if (passwordPolicy.storage !== "demo") return roles.map(role => ({ role, password: generatedPassword() }));
  return withPasswordPrompt(async secret => {
    const credentials = [];
    for (const role of roles) {
      const password = await secret(`New password for ${role}: `);
      if (!validNewPassword(password, passwordPolicy)) throw new Error(passwordPolicyMessage(passwordPolicy));
      if (credentials.some(record => record.password === password)) throw new Error("Use a different password for each account.");
      if (password !== await secret(`Confirm ${role} password: `)) throw new Error("Passwords did not match. No accounts were changed.");
      credentials.push({ role, password });
    }
    return credentials;
  });
}

let passwordPolicy;
try {
  passwordPolicy = configuredPasswordPolicy();
  const credentials = await collectCredentials(passwordPolicy);
  const accounts = [];
  for (const { role, password } of credentials) {
    accounts.push(await makeLocalAccount(`${role}@trustgate.example`, role, password, passwordPolicy));
  }
  await writeFile(localAccountsPath, JSON.stringify(accounts, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600
  });
  if (passwordPolicy.storage === "demo") console.log("Local demo accounts ready. Passwords were not printed.");
  else {
    console.log("Local test logins (passwords are only displayed here):");
    credentials.forEach(({ role, password }) => console.log(`${role}@trustgate.example  ${password}`));
  }
} catch (error) {
  const safe = ["Run this command in an interactive terminal.", "Use a different password for each account.",
    "Passwords did not match. No accounts were changed.", passwordPolicy && passwordPolicyMessage(passwordPolicy)];
  console.error(error.code === "EEXIST" ? "Local accounts already exist. No credentials were overwritten."
    : error.code === "INVALID_PASSWORD_POLICY" || safe.includes(error.message) ? error.message : "Could not save local test accounts.");
  process.exitCode = 1;
}
