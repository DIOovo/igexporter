import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

const migrationUrl = new URL(
  "../supabase/migrations/001_payment_loop.sql",
  import.meta.url,
);

async function readMigration(): Promise<string> {
  return readFile(migrationUrl, "utf8");
}

describe("durable payment-loop migration", () => {
  it("is additive and does not destroy existing production data", async () => {
    const migration = await readMigration();

    expect(migration).not.toMatch(/\bdrop\s+(?:table|column|schema)\b/i);
    expect(migration).not.toMatch(/\btruncate\b/i);
    expect(migration).not.toMatch(/\bdelete\s+from\b/i);
    expect(migration).toMatch(/create table if not exists public\.payment_events/i);
    expect(migration).toMatch(/create table if not exists public\.orders/i);
    expect(migration).toMatch(/create table if not exists public\.entitlement_grants/i);
    expect(migration).toMatch(/create table if not exists public\.entitlement_usage/i);
  });

  it("enforces provider-event and provider-order idempotency separately", async () => {
    const migration = await readMigration();

    expect(migration).toMatch(/unique\s*\(provider,\s*provider_event_id\)/i);
    expect(migration).toMatch(/unique\s*\(provider,\s*provider_order_id\)/i);
    expect(migration).toMatch(
      /entitlement_grants_provider_key_unique[\s\S]*?\(provider,\s*provider_grant_key\)/i,
    );
    expect(migration).toMatch(
      /insert into public\.payment_events[\s\S]*?on conflict\s*\(provider,\s*provider_event_id\)\s*do nothing/i,
    );
  });

  it("keeps grants and refund adjustments append-only and auditable", async () => {
    const migration = await readMigration();
    const grantsSection = migration.slice(
      migration.indexOf("create table if not exists public.entitlement_grants"),
      migration.indexOf("create table if not exists public.entitlement_usage"),
    );

    expect(grantsSection).toMatch(/rows_total integer not null check \(rows_total > 0\)/i);
    expect(grantsSection).toMatch(/rows_delta integer not null check \(rows_delta < 0\)/i);
    expect(grantsSection).toMatch(/unique\s*\(provider,\s*provider_adjustment_key\)/i);
    expect(migration).not.toMatch(/update\s+public\.entitlement_grants\b/i);
    expect(migration).not.toMatch(/delete\s+from\s+public\.entitlement_(?:grants|adjustments|usage)\b/i);
  });

  it("serializes reservations and settles only actual returned rows", async () => {
    const migration = await readMigration();
    const reserve = migration.slice(
      migration.indexOf("create or replace function public.reserve_export_rows"),
      migration.indexOf("create or replace function public.settle_export_rows"),
    );
    const settle = migration.slice(
      migration.indexOf("create or replace function public.settle_export_rows"),
      migration.indexOf("create or replace function public.release_export_rows"),
    );

    expect(reserve).toMatch(
      /from public\.billing_subjects where id = p_subject_id for update/i,
    );
    expect(reserve).toMatch(/v_reserved := least\(v_available, p_requested_rows\)/i);
    expect(reserve).toMatch(/u\.status = 'committed'/i);
    expect(reserve).toMatch(/u\.status = 'reserved'/i);
    expect(settle).toMatch(/p_actual_rows > v_usage\.rows_reserved/i);
    expect(settle).toMatch(/rows_consumed = p_actual_rows/i);
    expect(migration).toMatch(
      /status text not null default 'reserved' check \(status in \('reserved', 'committed', 'released'\)\)/i,
    );
  });

  it("releases failed reservations and protects all billing tables from browser roles", async () => {
    const migration = await readMigration();

    expect(migration).toMatch(
      /update public\.entitlement_usage set status = 'released', rows_consumed = 0/i,
    );
    for (const table of [
      "billing_subjects",
      "checkout_references",
      "payment_events",
      "orders",
      "subscriptions",
      "entitlement_grants",
      "entitlement_adjustments",
      "entitlement_usage",
    ]) {
      expect(migration).toMatch(
        new RegExp(`alter table public\\.${table} enable row level security`, "i"),
      );
    }
    expect(migration).not.toMatch(/create policy[\s\S]+?to\s+(?:anon|authenticated)/i);
    expect(migration).toMatch(
      /revoke all on function public\.reserve_export_rows\(uuid,integer,uuid\) from public/i,
    );
    expect(migration).toMatch(
      /grant execute on function public\.reserve_export_rows\(uuid,integer,uuid\) to service_role/i,
    );
    expect(migration).toMatch(
      /revoke execute on function public\.reserve_export_rows\(uuid,integer,uuid\) from anon, authenticated/i,
    );
    expect(migration).toMatch(/billing_period_start is null or g\.billing_period_start <= now\(\)/i);
    expect(migration).toMatch(/u\.expires_at > now\(\)/i);
    expect(migration).toMatch(/grant_entitlement_rows/i);
    expect(migration).toMatch(/record_refund_adjustment/i);
  });

  it("gives each anonymous billing subject one durable free grant", async () => {
    const migration = await readMigration();

    expect(migration).toMatch(
      /entitlement_grants_free_subject_unique[\s\S]*?\(billing_subject_id,\s*plan\) where plan = 'free'/i,
    );
    expect(migration).toMatch(
      /values \(p_subject_id, 'free', 500\) on conflict do nothing/i,
    );
  });
});
