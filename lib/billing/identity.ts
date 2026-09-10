import "server-only";

import { randomUUID } from "node:crypto";

import type { BillingStore } from "@/lib/billing/store";

export const BILLING_SUBJECT_COOKIE = "igexporter_billing_subject";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface BillingIdentity {
  cookieSubjectId: string;
  subjectId: string;
  shouldSetCookie: boolean;
}

function cookieValue(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }
}

export async function getOrCreateBillingIdentity(
  request: Request,
  store: Pick<BillingStore, "ensureBillingSubject" | "resolveCanonicalSubject">,
): Promise<BillingIdentity> {
  const existing = cookieValue(request, BILLING_SUBJECT_COOKIE);
  const cookieSubjectId = existing && UUID.test(existing) ? existing : randomUUID();
  await store.ensureBillingSubject(cookieSubjectId);
  const subjectId = await store.resolveCanonicalSubject(cookieSubjectId);
  return {
    cookieSubjectId,
    subjectId,
    shouldSetCookie: subjectId !== existing,
  };
}

export function billingCookieHeader(identity: BillingIdentity): string | undefined {
  if (!identity.shouldSetCookie) return undefined;
  return billingSubjectCookieHeader(identity.subjectId);
}

export function billingSubjectCookieHeader(subjectId: string): string {
  if (!UUID.test(subjectId)) throw new Error("Billing subject is invalid.");
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${BILLING_SUBJECT_COOKIE}=${encodeURIComponent(subjectId)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`;
}

export function readBillingSubjectId(request: Request): string | null {
  // This is the raw cookie subject only. Billing authorization must use
  // getOrCreateBillingIdentity() so verified aliases resolve server-side.
  const value = cookieValue(request, BILLING_SUBJECT_COOKIE);
  return value && UUID.test(value) ? value : null;
}
