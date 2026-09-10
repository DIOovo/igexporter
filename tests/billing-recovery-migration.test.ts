import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

const migrationUrl = new URL("../supabase/migrations/003_billing_recovery.sql", import.meta.url);

describe("billing recovery migration", () => {
  it("is additive and stores no plaintext email", async () => {
    const migration = await readFile(migrationUrl, "utf8");

    expect(migration).not.toMatch(/\btruncate\b|\bdrop\s+(?:table|column|schema)\b/i);
    expect(migration).not.toMatch(/\b(?:buyer_email|normalized_email|email)\s+(?:text|varchar)/i);
  });

  it("performs merge, mapping verification and claim completion in one RPC", async () => {
    const migration = await readFile(migrationUrl, "utf8");

    expect(migration).toMatch(/create or replace function public\.verify_and_merge_billing_subject/i);
    expect(migration).toMatch(/public\.merge_billing_subject\(p_subject_id, v_canonical_subject_id\)/i);
    expect(migration).toMatch(/verification_state = 'verified'/i);
    expect(migration).toMatch(/update public\.billing_identity_claims[\s\S]*?status = 'verified'/i);
    expect(migration).not.toMatch(/insert into public\.(?:entitlement_grants|entitlement_usage|orders|subscriptions)/i);
  });

  it("exposes the recovery RPC only to service_role", async () => {
    const migration = await readFile(migrationUrl, "utf8");

    expect(migration).toMatch(/revoke all on function public\.verify_and_merge_billing_subject\(uuid,text\) from public/i);
    expect(migration).toMatch(/revoke execute on function public\.verify_and_merge_billing_subject\(uuid,text\) from anon, authenticated/i);
    expect(migration).toMatch(/grant execute on function public\.verify_and_merge_billing_subject\(uuid,text\) to service_role/i);
  });
});
