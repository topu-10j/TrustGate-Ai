export const MAX_PASSWORD_BYTES = 256;
export const strongPasswordPolicy = Object.freeze({ minimum: 16, storage: "network" });
const demoPasswordPolicy = Object.freeze({ minimum: 4, storage: "demo" });

export function configuredPasswordPolicy(env = process.env) {
  const mode = env.TRUSTGATE_PASSWORD_POLICY ?? "strong";
  if (mode === "strong") return strongPasswordPolicy;
  if (mode === "demo" && env.NODE_ENV === "development") return demoPasswordPolicy;
  const message = mode === "demo" ? "Demo password policy requires NODE_ENV=development and is disabled in production."
    : "Set TRUSTGATE_PASSWORD_POLICY to strong or demo.";
  throw Object.assign(new Error(message), { code: "INVALID_PASSWORD_POLICY" });
}

export function validPasswordInput(password) {
  return typeof password === "string" && password.length > 0 && password.isWellFormed() &&
    Buffer.byteLength(password) <= MAX_PASSWORD_BYTES;
}

export function validNewPassword(password, policy) {
  return validPasswordInput(password) && [...password].length >= policy.minimum;
}

export function passwordPolicyMessage(policy) {
  return `Password must be at least ${policy.minimum} characters and at most ${MAX_PASSWORD_BYTES} UTF-8 bytes.`;
}

// Fixed SQL fragments shared by network startup, sign-in and session authorization.
export function networkPasswordComparison(policy) {
  return policy.storage === "demo" ? "IN ('network', 'demo')" : "= 'network'";
}
