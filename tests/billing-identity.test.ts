import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BILLING_SUBJECT_COOKIE,
  billingCookieHeader,
  getOrCreateBillingIdentity,
  readBillingSubjectId,
} from "@/lib/billing/identity";

const existingSubjectId = "11111111-1111-4111-8111-111111111111";
const canonicalSubjectId = "22222222-2222-4222-8222-222222222222";

describe("anonymous billing identity", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reuses a valid opaque cookie but still ensures its durable DB record", async () => {
    const ensureBillingSubject = vi.fn().mockResolvedValue(undefined);
    const resolveCanonicalSubject = vi.fn().mockResolvedValue(existingSubjectId);
    const request = new Request("https://igfollowerexporter.com/", {
      headers: { cookie: `${BILLING_SUBJECT_COOKIE}=${existingSubjectId}` },
    });

    const identity = await getOrCreateBillingIdentity(
      request,
      { ensureBillingSubject, resolveCanonicalSubject } as never,
    );

    expect(identity).toEqual({
      cookieSubjectId: existingSubjectId,
      subjectId: existingSubjectId,
      shouldSetCookie: false,
    });
    expect(ensureBillingSubject).toHaveBeenCalledWith(existingSubjectId);
    expect(resolveCanonicalSubject).toHaveBeenCalledWith(existingSubjectId);
    expect(billingCookieHeader(identity)).toBeUndefined();
    expect(readBillingSubjectId(request)).toBe(existingSubjectId);
  });

  it("rejects a browser-chosen non-UUID identity and replaces it server-side", async () => {
    const ensureBillingSubject = vi.fn().mockResolvedValue(undefined);
    const resolveCanonicalSubject = vi.fn().mockImplementation(async (subjectId) => subjectId);
    const request = new Request("http://localhost/", {
      headers: { cookie: `${BILLING_SUBJECT_COOKIE}=attacker-controlled-id` },
    });

    const identity = await getOrCreateBillingIdentity(
      request,
      { ensureBillingSubject, resolveCanonicalSubject } as never,
    );

    expect(identity.subjectId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(identity.subjectId).not.toBe("attacker-controlled-id");
    expect(identity.shouldSetCookie).toBe(true);
    expect(ensureBillingSubject).toHaveBeenCalledWith(identity.subjectId);
  });

  it("resolves a verified alias cookie and refreshes it to the canonical subject", async () => {
    const ensureBillingSubject = vi.fn().mockResolvedValue(undefined);
    const resolveCanonicalSubject = vi.fn().mockResolvedValue(canonicalSubjectId);
    const request = new Request("https://igfollowerexporter.com/", {
      headers: { cookie: `${BILLING_SUBJECT_COOKIE}=${existingSubjectId}` },
    });

    const identity = await getOrCreateBillingIdentity(request, {
      ensureBillingSubject,
      resolveCanonicalSubject,
    } as never);

    expect(identity).toEqual({
      cookieSubjectId: existingSubjectId,
      subjectId: canonicalSubjectId,
      shouldSetCookie: true,
    });
    expect(ensureBillingSubject).toHaveBeenCalledTimes(1);
    expect(ensureBillingSubject).toHaveBeenCalledWith(existingSubjectId);
    expect(billingCookieHeader(identity)).toContain(
      `${BILLING_SUBJECT_COOKIE}=${canonicalSubjectId}`,
    );
  });

  it("emits an HttpOnly SameSite cookie and adds Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const identity = {
      cookieSubjectId: existingSubjectId,
      subjectId: existingSubjectId,
      shouldSetCookie: true,
    };

    const header = billingCookieHeader(identity);

    expect(header).toContain(`${BILLING_SUBJECT_COOKIE}=${existingSubjectId}`);
    expect(header).toContain("Path=/");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Secure");
    expect(header).not.toContain("Domain=");
  });
});
