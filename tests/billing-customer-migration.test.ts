import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

const migrationUrl = new URL(
  "../supabase/migrations/002_billing_customer_identity.sql",
  import.meta.url,
);

async function readMigration(): Promise<string> {
  return readFile(migrationUrl, "utf8");
}

function functionSection(migration: string, name: string, next: string): string {
  return migration.slice(
    migration.indexOf(`create or replace function public.${name}`),
    migration.indexOf(`create or replace function public.${next}`),
  );
}

describe("billing customer identity migration", () => {
  it("is additive, leaves anonymous data unchanged, and stores no plaintext email", async () => {
    const migration = await readMigration();

    expect(migration).not.toMatch(/\btruncate\b/i);
    expect(migration).not.toMatch(/\bdrop\s+(?:table|column|schema)\b/i);
    expect(migration).not.toMatch(/\b(?:email|normalized_email|email_domain)\s+(?:text|varchar)/i);
    expect(migration).not.toMatch(/insert into public\.billing_customers\s+select/i);
    expect(migration).not.toMatch(/update public\.billing_subjects/i);
  });

  it("creates unique HMAC customers and prevents a subject belonging to two customers", async () => {
    const migration = await readMigration();

    expect(migration).toMatch(/create table if not exists public\.billing_customers/i);
    expect(migration).toMatch(/email_identity_hmac text not null unique/i);
    expect(migration).toMatch(/canonical_subject_id uuid not null unique references public\.billing_subjects\(id\)/i);
    expect(migration).toMatch(/create table if not exists public\.billing_customer_subjects/i);
    expect(migration).toMatch(/billing_subject_id uuid not null unique references public\.billing_subjects\(id\)/i);
    expect(migration).toMatch(/primary key \(customer_id, billing_subject_id\)/i);
    expect(migration).toMatch(/create table if not exists public\.billing_identity_claims/i);
  });

  it("keeps browser roles out and grants only service-role data and RPC access", async () => {
    const migration = await readMigration();

    for (const table of [
      "billing_customers",
      "billing_customer_subjects",
      "billing_identity_claims",
    ]) {
      expect(migration).toMatch(new RegExp(
        `alter table public\\.${table} enable row level security`,
        "i",
      ));
      expect(migration).toMatch(new RegExp(
        `revoke all on table public\\.${table} from anon, authenticated`,
        "i",
      ));
      expect(migration).toMatch(new RegExp(
        `grant select, insert, update, delete on table public\\.${table} to service_role`,
        "i",
      ));
    }
    for (const signature of [
      "find_or_create_billing_customer\\(text,uuid\\)",
      "merge_billing_subject\\(uuid,uuid\\)",
    ]) {
      expect(migration).toMatch(new RegExp(
        `revoke all on function public\\.${signature} from public`,
        "i",
      ));
      expect(migration).toMatch(new RegExp(
        `revoke execute on function public\\.${signature} from anon, authenticated`,
        "i",
      ));
      expect(migration).toMatch(new RegExp(
        `grant execute on function public\\.${signature} to service_role`,
        "i",
      ));
    }
  });

  it("creates the first customer but returns conflict for an unknown subject", async () => {
    const migration = await readMigration();
    const create = functionSection(
      migration,
      "find_or_create_billing_customer",
      "merge_billing_subject",
    );

    expect(create).toMatch(/where email_identity_hmac = p_email_identity_hmac[\s\S]*?for update/i);
    expect(create).toMatch(/return query select 'existing'::text/i);
    expect(create).toMatch(/return query select 'conflict'::text/i);
    expect(create).toMatch(/insert into public\.billing_customers \(email_identity_hmac, canonical_subject_id\)/i);
    expect(create).toMatch(/'waffo_observed', 'waffo_first_purchase'/i);
  });

  it("does not regenerate a Free grant for a merged alias with an old cookie", async () => {
    const migration = await readMigration();
    const ensure = functionSection(
      migration,
      "ensure_billing_subject",
      "find_or_create_billing_customer",
    );

    expect(ensure).toMatch(/from public\.billing_customer_subjects m/i);
    expect(ensure).toMatch(/join public\.billing_customers c on c\.id = m\.customer_id/i);
    expect(ensure).toMatch(/c\.canonical_subject_id <> p_subject_id/i);
    expect(ensure).toMatch(/values \(p_subject_id, 'free', 500\) on conflict do nothing/i);
  });

  it("locks A and B deterministically and safely handles same-subject merge and replay", async () => {
    const migration = await readMigration();
    const merge = migration.slice(
      migration.indexOf("create or replace function public.merge_billing_subject"),
      migration.indexOf("revoke all on function public.find_or_create_billing_customer"),
    );

    expect(merge).toMatch(/if p_source_subject_id = p_target_subject_id then[\s\S]*?return true/i);
    expect(merge).toMatch(/where id in \(p_source_subject_id, p_target_subject_id\)[\s\S]*?order by id[\s\S]*?for update/i);
    expect(merge).toMatch(/v_locked_count <> 2/i);
    expect(merge).toMatch(/return true/i);
    expect(merge).not.toMatch(/insert into public\.entitlement_(?:grants|usage|adjustments)/i);
  });

  it("moves every paid ledger owner without copying rows", async () => {
    const migration = await readMigration();
    const merge = migration.slice(
      migration.indexOf("create or replace function public.merge_billing_subject"),
      migration.indexOf("revoke all on function public.find_or_create_billing_customer"),
    );

    for (const table of [
      "checkout_references",
      "orders",
      "subscriptions",
      "entitlement_grants",
      "entitlement_adjustments",
      "entitlement_usage",
    ]) {
      expect(merge).toMatch(new RegExp(
        `update public\\.${table}[\\s\\S]*?set billing_subject_id = p_target_subject_id[\\s\\S]*?where billing_subject_id = p_source_subject_id`,
        "i",
      ));
    }
    expect(merge).not.toMatch(/insert into public\.(?:checkout_references|orders|subscriptions|entitlement_grants|entitlement_adjustments|entitlement_usage)/i);
  });

  it("keeps all usage and orders while collapsing A+B to one Free 500 grant", async () => {
    const migration = await readMigration();
    const merge = migration.slice(
      migration.indexOf("create or replace function public.merge_billing_subject"),
      migration.indexOf("revoke all on function public.find_or_create_billing_customer"),
    );

    expect(merge).toMatch(/v_target_has_free[\s\S]*?delete from public\.entitlement_grants[\s\S]*?billing_subject_id = p_source_subject_id and plan = 'free'/i);
    expect(merge).toMatch(/else[\s\S]*?update public\.entitlement_grants[\s\S]*?billing_subject_id = p_target_subject_id[\s\S]*?plan = 'free'/i);
    expect(merge).toMatch(/update public\.entitlement_usage[\s\S]*?billing_subject_id = p_target_subject_id/i);
    expect(merge).toMatch(/update public\.orders[\s\S]*?billing_subject_id = p_target_subject_id/i);
    expect(merge).not.toMatch(/delete from public\.(?:entitlement_usage|orders|subscriptions|entitlement_adjustments)/i);
  });
});
