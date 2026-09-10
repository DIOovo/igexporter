import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { GET } from "@/app/api/billing/recovery/callback/route";
import { POST } from "@/app/api/billing/recovery/start/route";
import { BILLING_SUBJECT_COOKIE } from "@/lib/billing/identity";
import { createEmailIdentityHmac } from "@/lib/billing/customer-identity";

const mocks = vi.hoisted(() => ({
  auth: {
    signInWithOtp: vi.fn(),
    exchangeCodeForSession: vi.fn(),
    getUser: vi.fn(),
    signOut: vi.fn(),
  },
  store: {
    ensureBillingSubject: vi.fn(),
    resolveCanonicalSubject: vi.fn(),
    verifyAndMergeBillingSubject: vi.fn(),
  },
}));

vi.mock("@/lib/supabase/recovery-auth", () => ({
  createRecoveryAuthClient: vi.fn(() => ({ auth: mocks.auth })),
}));
vi.mock("@/lib/billing/store", () => ({
  getBillingStore: vi.fn(() => mocks.store),
}));

const subjectA = "11111111-1111-4111-8111-111111111111";
const subjectB = "22222222-2222-4222-8222-222222222222";

function startRequest(body: unknown) {
  return new NextRequest("https://igfollowerexporter.com/api/billing/recovery/start", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: `${BILLING_SUBJECT_COOKIE}=${subjectB}`,
    },
    body: JSON.stringify(body),
  });
}

function callbackRequest(query: string) {
  return new NextRequest(`https://igfollowerexporter.com/api/billing/recovery/callback?${query}`, {
    headers: { cookie: `${BILLING_SUBJECT_COOKIE}=${subjectB}` },
  });
}

describe("billing recovery routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("BILLING_IDENTITY_HMAC_SECRET", "recovery-secret");
    mocks.store.resolveCanonicalSubject.mockImplementation(async (subject: string) => subject);
    mocks.auth.signInWithOtp.mockResolvedValue({ error: null });
    mocks.auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    mocks.auth.getUser.mockResolvedValue({
      data: { user: { email: "verified@example.com", email_confirmed_at: "2026-09-10T00:00:00Z" } },
      error: null,
    });
    mocks.auth.signOut.mockResolvedValue({ error: null });
    mocks.store.verifyAndMergeBillingSubject.mockResolvedValue({ canonicalSubjectId: subjectA });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("returns the same generic response whether the Auth provider accepts or rejects the email", async () => {
    const accepted = await POST(startRequest({ email: "known@example.com" }));
    mocks.auth.signInWithOtp.mockResolvedValueOnce({ error: new Error("provider rejection") });
    const rejected = await POST(startRequest({ email: "unknown@example.com" }));

    expect(accepted.status).toBe(200);
    expect(rejected.status).toBe(200);
    expect(await accepted.json()).toEqual({ ok: true });
    expect(await rejected.json()).toEqual({ ok: true });
  });

  it("does not accept client-supplied identity fields", async () => {
    const response = await POST(startRequest({
      email: "buyer@example.com",
      subjectId: subjectA,
      customerId: "customer-x",
      hmac: "a".repeat(64),
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.auth.signInWithOtp).not.toHaveBeenCalled();
    expect(mocks.store.verifyAndMergeBillingSubject).not.toHaveBeenCalled();
  });

  it("uses a fixed callback and never returns customer state", async () => {
    const response = await POST(startRequest({ email: "buyer@example.com" }));

    expect(mocks.auth.signInWithOtp).toHaveBeenCalledWith(expect.objectContaining({
      email: "buyer@example.com",
      options: expect.objectContaining({
        emailRedirectTo: expect.stringMatching(/\/api\/billing\/recovery\/callback$/),
      }),
    }));
    expect(await response.json()).toEqual({ ok: true });
  });

  it("ignores query email, trusts the verified user, merges B to A and updates the billing cookie", async () => {
    const response = await GET(callbackRequest(
      `code=valid-code&email=attacker%40example.com&subject=${subjectA}`,
    ));

    expect(mocks.store.verifyAndMergeBillingSubject).toHaveBeenCalledWith(
      subjectB,
      createEmailIdentityHmac("verified@example.com", "recovery-secret"),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toMatch(/\/payment\/recovery\?status=complete$/);
    expect(response.headers.get("set-cookie")).toContain(`${BILLING_SUBJECT_COOKIE}=${subjectA}`);
    expect(mocks.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("does not merge for malformed callback or failed Auth exchange", async () => {
    const malformed = await GET(callbackRequest(
      "token_hash=attacker-bearer-token&type=email&email=attacker%40example.com",
    ));
    mocks.auth.exchangeCodeForSession.mockResolvedValueOnce({ error: new Error("invalid") });
    const failed = await GET(callbackRequest("code=invalid"));

    expect(malformed.status).toBe(303);
    expect(failed.status).toBe(303);
    expect(malformed.headers.get("location")).toMatch(/\/payment\/recovery\?status=complete$/);
    expect(failed.headers.get("location")).toMatch(/\/payment\/recovery\?status=complete$/);
    expect(mocks.auth.getUser).not.toHaveBeenCalled();
    expect(mocks.store.verifyAndMergeBillingSubject).not.toHaveBeenCalled();
  });

  it("safely handles A to A recovery without changing the response contract", async () => {
    mocks.store.resolveCanonicalSubject.mockResolvedValue(subjectA);
    mocks.store.verifyAndMergeBillingSubject.mockResolvedValue({ canonicalSubjectId: subjectA });

    const response = await GET(callbackRequest("code=valid"));

    expect(mocks.store.verifyAndMergeBillingSubject).toHaveBeenCalledWith(
      subjectA,
      expect.stringMatching(/^[0-9a-f]{64}$/),
    );
    expect(response.headers.get("set-cookie")).toContain(`${BILLING_SUBJECT_COOKIE}=${subjectA}`);
  });

  it("does not log email, HMAC or callback tokens", async () => {
    const info = vi.spyOn(console, "info");
    const error = vi.spyOn(console, "error");
    const hmac = createEmailIdentityHmac("verified@example.com", "recovery-secret");

    await POST(startRequest({ email: "verified@example.com" }));
    await GET(callbackRequest("code=private-token"));

    const logs = JSON.stringify([info.mock.calls, error.mock.calls]);
    expect(logs).not.toContain("verified@example.com");
    expect(logs).not.toContain(hmac);
    expect(logs).not.toContain("private-token");
  });
});
