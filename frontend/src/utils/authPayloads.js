export function buildVerificationFields(verification) {
  if (verification == null) return {};
  if (typeof verification !== "object" || Array.isArray(verification)) throw new Error("Invalid verification input.");
  const hasOtp = verification.otp !== undefined;
  const hasRecovery = verification.recoveryCode !== undefined;
  if (hasOtp && hasRecovery) throw new Error("Provide either an authenticator code or a recovery code, not both.");
  if (hasOtp && (typeof verification.otp !== "string" || !/^\d{6}$/.test(verification.otp))) throw new Error("Enter the six-digit authenticator code.");
  if (hasRecovery && (typeof verification.recoveryCode !== "string" || !/^[a-f0-9]{32}$/i.test(verification.recoveryCode))) throw new Error("Enter a valid recovery code.");
  return hasOtp ? { otp: verification.otp } : hasRecovery ? { recoveryCode: verification.recoveryCode } : {};
}

export function validOrganizationSlug(value) {
  return typeof value === "string" && /^[a-z][a-z0-9_]{0,29}$/.test(value);
}

export function buildLoginPayload(email, password, verification) {
  return { email, password, ...buildVerificationFields(verification) };
}
