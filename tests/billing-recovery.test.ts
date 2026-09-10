import { afterEach, describe, expect, it, vi } from "vitest";

import { createEmailIdentityHmac } from "@/lib/billing/customer-identity";
import {
  completeBillingRecovery,
  establishRecoverySession,
  parseRecoveryEmail,
  startBillingRecovery,
} from "@/lib/billing/recovery";

describe("billing recovery service", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("validates recovery email format and length", () => {
    expect(parseRecoveryEmail(" Buyer@Example.com ")).toBe("Buyer@Example.com");
    expect(parseRecoveryEmail("missing-at.example.com")).toBeNull();
    expect(parseRecoveryEmail("a@b." + "x".repeat(251))).toBeNull();
    expect(parseRecoveryEmail({ email: "buyer@example.com" })).toBeNull();
  });

  it("starts only a fixed passwordless flow and permits first-time Auth users", async () => {
    const signInWithOtp = vi.fn().mockResolvedValue({ error: null });

    await startBillingRecovery(
      "buyer@example.com",
      "https://igfollowerexporter.com/api/billing/recovery/callback",
      { signInWithOtp },
    );

    expect(signInWithOtp).toHaveBeenCalledWith({
      email: "buyer@example.com",
      options: {
        emailRedirectTo: "https://igfollowerexporter.com/api/billing/recovery/callback",
        shouldCreateUser: true,
      },
    });
  });

  it("uses the official PKCE code exchange", async () => {
    const exchangeCodeForSession = vi.fn().mockResolvedValue({ error: null });

    await expect(establishRecoverySession(
      { exchangeCodeForSession },
      { code: "auth-code", flowId: "flow-id" },
    )).resolves.toBe(true);
    expect(exchangeCodeForSession).toHaveBeenCalledWith("auth-code", { flowId: "flow-id" });
  });

  it("rejects malformed or failed callback credentials", async () => {
    const exchangeCodeForSession = vi.fn().mockResolvedValue({ error: new Error("invalid") });

    await expect(establishRecoverySession(
      { exchangeCodeForSession },
      { code: "invalid" },
    )).resolves.toBe(false);
    await expect(establishRecoverySession(
      { exchangeCodeForSession },
      {},
    )).resolves.toBe(false);
  });

  it("trusts only the verified Auth user email, HMACs it, and clears the session", async () => {
    vi.stubEnv("BILLING_IDENTITY_HMAC_SECRET", "recovery-secret");
    const verifiedEmail = " Verified@Example.com ";
    const getUser = vi.fn().mockResolvedValue({
      data: { user: { email: verifiedEmail, email_confirmed_at: "2026-09-10T00:00:00Z" } },
      error: null,
    });
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const verifyAndMergeBillingSubject = vi.fn().mockResolvedValue({
      canonicalSubjectId: "subject-a",
    });

    await expect(completeBillingRecovery({
      auth: { getUser, signOut } as never,
      store: { verifyAndMergeBillingSubject },
      subjectId: "subject-b",
    })).resolves.toBe("subject-a");

    expect(verifyAndMergeBillingSubject).toHaveBeenCalledWith(
      "subject-b",
      createEmailIdentityHmac(verifiedEmail, "recovery-secret"),
    );
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("grants nothing when verified email has no customer and still clears the session", async () => {
    vi.stubEnv("BILLING_IDENTITY_HMAC_SECRET", "recovery-secret");
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const verifyAndMergeBillingSubject = vi.fn().mockResolvedValue({ canonicalSubjectId: null });

    await expect(completeBillingRecovery({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { email: "unknown@example.com", email_confirmed_at: "2026-09-10" } },
          error: null,
        }),
        signOut,
      } as never,
      store: { verifyAndMergeBillingSubject },
      subjectId: "subject-b",
    })).resolves.toBeNull();
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("cannot use a different verified email to take over another customer", async () => {
    vi.stubEnv("BILLING_IDENTITY_HMAC_SECRET", "recovery-secret");
    const customerAIdentity = createEmailIdentityHmac(
      "owner-a@example.com",
      "recovery-secret",
    );
    const verifyAndMergeBillingSubject = vi.fn().mockImplementation(
      async (_subjectId: string, identity: string) => ({
        canonicalSubjectId: identity === customerAIdentity ? "subject-a" : null,
      }),
    );

    await expect(completeBillingRecovery({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { email: "owner-b@example.com", email_confirmed_at: "2026-09-10" } },
          error: null,
        }),
        signOut: vi.fn().mockResolvedValue({ error: null }),
      } as never,
      store: { verifyAndMergeBillingSubject },
      subjectId: "subject-b",
    })).resolves.toBeNull();
    expect(verifyAndMergeBillingSubject).not.toHaveBeenCalledWith(
      "subject-b",
      customerAIdentity,
    );
  });

  it("does not authorize an unconfirmed or failed Auth identity", async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const verifyAndMergeBillingSubject = vi.fn();

    await expect(completeBillingRecovery({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { email: "query@example.com", email_confirmed_at: null } },
          error: null,
        }),
        signOut,
      } as never,
      store: { verifyAndMergeBillingSubject },
      subjectId: "subject-b",
    })).resolves.toBeNull();
    expect(verifyAndMergeBillingSubject).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
