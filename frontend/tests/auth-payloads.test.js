import test from "node:test";
import assert from "node:assert/strict";
import { buildLoginPayload, buildVerificationFields, validOrganizationSlug } from "../src/utils/authPayloads.js";

test("login keeps an authenticator code as a six-character string including leading zeroes", () => {
  assert.deepEqual(buildLoginPayload("user@example.com", "password", { otp: "004271" }), {
    email: "user@example.com", password: "password", otp: "004271"
  });
});

test("login sends a recovery code instead of an OTP", () => {
  const recoveryCode = "0123456789abcdef0123456789abcdef";
  assert.deepEqual(buildVerificationFields({ recoveryCode }), { recoveryCode });
});

test("verification rejects invalid codes and never sends both verification methods", () => {
  assert.throws(() => buildVerificationFields({ otp: 123456 }), /six-digit/);
  assert.throws(() => buildVerificationFields({ otp: "12345" }), /six-digit/);
  assert.throws(() => buildVerificationFields({ recoveryCode: "not-a-recovery-code" }), /recovery code/);
  assert.throws(() => buildVerificationFields({ otp: "123456", recoveryCode: "0123456789abcdef0123456789abcdef" }), /either/);
});

test("organization slugs follow the backend slug format", () => {
  assert.equal(validOrganizationSlug("default"), true);
  assert.equal(validOrganizationSlug("example_org"), true);
  assert.equal(validOrganizationSlug("Example-Org"), false);
  assert.equal(validOrganizationSlug("../admin"), false);
});
