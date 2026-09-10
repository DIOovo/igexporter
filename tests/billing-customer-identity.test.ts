import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BillingIdentityConfigurationError,
  createEmailIdentityHmac,
  emailIdentityHmacEquals,
  normalizeBillingEmail,
} from "@/lib/billing/customer-identity";
import { SupabaseBillingStore } from "@/lib/billing/store";

describe("billing customer email identity", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("normalizes only case and surrounding whitespace", () => {
    expect(normalizeBillingEmail("  Buyer+Exports@Gmail.COM  "))
      .toBe("buyer+exports@gmail.com");
  });

  it("does not apply Gmail dot stripping or remove aliases", () => {
    expect(normalizeBillingEmail("First.Last+Starter@gmail.com"))
      .toBe("first.last+starter@gmail.com");
  });

  it("creates a deterministic HMAC-SHA256 hex identity", () => {
    const first = createEmailIdentityHmac(" Buyer@Example.com ", "secret-one");
    const second = createEmailIdentityHmac("buyer@example.COM", "secret-one");

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toBe(first);
    expect(emailIdentityHmacEquals(first, second)).toBe(true);
  });

  it("produces different identities with different secrets", () => {
    const first = createEmailIdentityHmac("buyer@example.com", "secret-one");
    const second = createEmailIdentityHmac("buyer@example.com", "secret-two");

    expect(second).not.toBe(first);
    expect(emailIdentityHmacEquals(first, second)).toBe(false);
  });

  it("fails closed when the HMAC secret is missing", () => {
    vi.stubEnv("BILLING_IDENTITY_HMAC_SECRET", "");

    expect(() => createEmailIdentityHmac("buyer@example.com"))
      .toThrow(BillingIdentityConfigurationError);
  });

  it("rejects empty email input and invalid digest comparisons", () => {
    expect(() => normalizeBillingEmail("   ")).toThrow("Billing email is invalid.");
    expect(emailIdentityHmacEquals("not-a-digest", "not-a-digest")).toBe(false);
  });

  it("does not log the email or resulting HMAC", () => {
    const log = vi.spyOn(console, "log");
    const info = vi.spyOn(console, "info");
    const error = vi.spyOn(console, "error");

    createEmailIdentityHmac("private@example.com", "secret-one");

    expect(log).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});

describe("billing customer store primitives", () => {
  function resolverStore(data: unknown) {
    const maybeSingle = vi.fn().mockResolvedValue({ data, error: null });
    const query = {
      eq: vi.fn(),
      maybeSingle,
    };
    query.eq.mockReturnValue(query);
    const select = vi.fn().mockReturnValue(query);
    const from = vi.fn().mockReturnValue({ select });
    return {
      from,
      query,
      store: new SupabaseBillingStore({ from } as never),
    };
  }

  it("resolves an unknown anonymous subject to itself without creating records", async () => {
    const { from, store } = resolverStore(null);

    await expect(store.resolveCanonicalSubject("subject-unknown"))
      .resolves.toBe("subject-unknown");
    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("billing_customer_subjects");
  });

  it("keeps a canonical subject unchanged", async () => {
    const { store } = resolverStore({
      verification_state: "verified",
      customer: { canonical_subject_id: "subject-a" },
    });

    await expect(store.resolveCanonicalSubject("subject-a")).resolves.toBe("subject-a");
  });

  it("resolves verified aliases B and C to canonical A", async () => {
    const { query, store } = resolverStore({
      verification_state: "verified",
      customer: { canonical_subject_id: "subject-a" },
    });

    await expect(store.resolveCanonicalSubject("subject-b")).resolves.toBe("subject-a");
    await expect(store.resolveCanonicalSubject("subject-c")).resolves.toBe("subject-a");
    expect(query.eq).toHaveBeenCalledWith("verification_state", "verified");
  });

  it.each(["waffo_observed", "pending", "unverified", "rejected"])(
    "does not resolve %s relationships to canonical",
    async (verificationState) => {
      const { store } = resolverStore({
        verification_state: verificationState,
        customer: { canonical_subject_id: "subject-a" },
      });

      await expect(store.resolveCanonicalSubject("subject-b")).resolves.toBe("subject-b");
    },
  );

  it("is replay-safe and does not create customers or mappings", async () => {
    const { from, store } = resolverStore({
      verification_state: "verified",
      customer: [{ canonical_subject_id: "subject-a" }],
    });

    await expect(store.resolveCanonicalSubject("subject-b")).resolves.toBe("subject-a");
    await expect(store.resolveCanonicalSubject("subject-b")).resolves.toBe("subject-a");
    expect(from).toHaveBeenCalledTimes(2);
  });

  it("loads a customer by email HMAC without using plaintext email", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: "customer-1",
        email_identity_hmac: "a".repeat(64),
        canonical_subject_id: "subject-a",
        created_at: "2026-09-09T00:00:00.000Z",
        updated_at: "2026-09-09T00:00:00.000Z",
      },
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });
    const store = new SupabaseBillingStore({ from } as never);

    await expect(store.findBillingCustomerByEmailHmac("a".repeat(64))).resolves.toEqual({
      id: "customer-1",
      emailIdentityHmac: "a".repeat(64),
      canonicalSubjectId: "subject-a",
      createdAt: "2026-09-09T00:00:00.000Z",
      updatedAt: "2026-09-09T00:00:00.000Z",
    });
    expect(from).toHaveBeenCalledWith("billing_customers");
    expect(eq).toHaveBeenCalledWith("email_identity_hmac", "a".repeat(64));
  });

  it("returns the atomic customer creation outcome", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        binding_outcome: "created",
        returned_customer_id: "customer-1",
        returned_canonical_subject_id: "subject-a",
      }],
      error: null,
    });
    const store = new SupabaseBillingStore({ rpc } as never);

    await expect(store.findOrCreateBillingCustomer("b".repeat(64), "subject-a"))
      .resolves.toEqual({
        outcome: "created",
        customerId: "customer-1",
        canonicalSubjectId: "subject-a",
      });
    expect(rpc).toHaveBeenCalledWith("find_or_create_billing_customer", {
      p_email_identity_hmac: "b".repeat(64),
      p_subject_id: "subject-a",
    });
  });

  it("preserves an existing-customer conflict instead of binding an unknown subject", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        binding_outcome: "conflict",
        returned_customer_id: "customer-1",
        returned_canonical_subject_id: "subject-a",
      }],
      error: null,
    });
    const store = new SupabaseBillingStore({ rpc } as never);

    await expect(store.findOrCreateBillingCustomer("c".repeat(64), "subject-b"))
      .resolves.toMatchObject({ outcome: "conflict", canonicalSubjectId: "subject-a" });
  });

  it("does not create a claim when the first observed buyer becomes canonical", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        binding_outcome: "created",
        returned_customer_id: "customer-1",
        returned_canonical_subject_id: "subject-a",
      }],
      error: null,
    });
    const from = vi.fn();
    const store = new SupabaseBillingStore({ rpc, from } as never);

    await expect(store.observeBuyerIdentity({
      subjectId: "subject-a",
      emailIdentityHmac: "d".repeat(64),
      providerOrderId: "order-a",
    })).resolves.toBe("created_customer");
    expect(from).not.toHaveBeenCalled();
  });

  it("does not create a claim when the observed subject is already canonical", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        binding_outcome: "existing",
        returned_customer_id: "customer-1",
        returned_canonical_subject_id: "subject-a",
      }],
      error: null,
    });
    const from = vi.fn();
    const store = new SupabaseBillingStore({ rpc, from } as never);

    await expect(store.observeBuyerIdentity({
      subjectId: "subject-a",
      emailIdentityHmac: "e".repeat(64),
      providerOrderId: "order-a-renewal",
    })).resolves.toBe("canonical_match");
    expect(from).not.toHaveBeenCalled();
  });

  it("creates only a pending claim when the same buyer appears on another subject", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        binding_outcome: "conflict",
        returned_customer_id: "customer-1",
        returned_canonical_subject_id: "subject-a",
      }],
      error: null,
    });
    const insert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn().mockReturnValue({ insert });
    const store = new SupabaseBillingStore({ rpc, from } as never);

    await expect(store.observeBuyerIdentity({
      subjectId: "subject-b",
      emailIdentityHmac: "f".repeat(64),
      providerOrderId: "order-b",
    })).resolves.toBe("pending_verification");
    expect(from).toHaveBeenCalledWith("billing_identity_claims");
    expect(insert).toHaveBeenCalledWith({
      customer_id: "customer-1",
      billing_subject_id: "subject-b",
      provider: "waffo",
      provider_order_id: "order-b",
      status: "pending",
    });
  });

  it("treats a duplicate pending claim as an idempotent observation", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        binding_outcome: "conflict",
        returned_customer_id: "customer-1",
        returned_canonical_subject_id: "subject-a",
      }],
      error: null,
    });
    const insert = vi.fn().mockResolvedValue({
      error: { code: "23505", message: "duplicate key" },
    });
    const from = vi.fn().mockReturnValue({ insert });
    const store = new SupabaseBillingStore({ rpc, from } as never);

    await expect(store.observeBuyerIdentity({
      subjectId: "subject-b",
      emailIdentityHmac: "f".repeat(64),
      providerOrderId: "order-b",
    })).resolves.toBe("already_observed");
  });

  it("delegates subject merging to one atomic RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    const store = new SupabaseBillingStore({ rpc } as never);

    await expect(store.mergeBillingSubject("subject-b", "subject-a")).resolves.toBeUndefined();
    expect(rpc).toHaveBeenCalledWith("merge_billing_subject", {
      p_source_subject_id: "subject-b",
      p_target_subject_id: "subject-a",
    });
  });

  it("delegates verified recovery to the atomic HMAC-only RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: "subject-a", error: null });
    const store = new SupabaseBillingStore({ rpc } as never);

    await expect(store.verifyAndMergeBillingSubject("subject-b", "a".repeat(64)))
      .resolves.toEqual({ canonicalSubjectId: "subject-a" });
    expect(rpc).toHaveBeenCalledWith("verify_and_merge_billing_subject", {
      p_subject_id: "subject-b",
      p_email_identity_hmac: "a".repeat(64),
    });
  });
});
