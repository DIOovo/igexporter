import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

const HMAC_HEX = /^[0-9a-f]{64}$/;

export class BillingIdentityConfigurationError extends Error {
  constructor() {
    super("Billing customer identity is not configured.");
    this.name = "BillingIdentityConfigurationError";
  }
}

export function normalizeBillingEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!normalized) throw new Error("Billing email is invalid.");
  return normalized;
}

export function createEmailIdentityHmac(
  email: string,
  secret: string | undefined = process.env.BILLING_IDENTITY_HMAC_SECRET,
): string {
  if (!secret?.trim()) throw new BillingIdentityConfigurationError();
  return createHmac("sha256", secret)
    .update(normalizeBillingEmail(email), "utf8")
    .digest("hex");
}

export function emailIdentityHmacEquals(left: string, right: string): boolean {
  if (!HMAC_HEX.test(left) || !HMAC_HEX.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}
