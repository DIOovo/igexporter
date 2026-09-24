import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

const migrationUrl = new URL(
  "../supabase/migrations/014_daily_export_ip_limit.sql",
  import.meta.url,
);

describe("daily export IP limit migration", () => {
  it("keeps the counter private and stores no raw request data", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    const table = sql.slice(
      sql.indexOf("create table public.daily_export_ip_usage"),
      sql.indexOf("alter table public.daily_export_ip_usage"),
    );

    expect(table).toContain("ip_hash text not null");
    expect(table).toContain("usage_date date not null");
    expect(table).toContain("export_count integer not null default 0");
    expect(table).toContain("primary key (ip_hash, usage_date)");
    expect(table).not.toMatch(/raw_ip|instagram_handle|billing_subject/i);
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("revoke all on table public.daily_export_ip_usage from public, anon, authenticated");
  });

  it("increments under a row lock inside the atomic job-creation RPC", async () => {
    const sql = await readFile(migrationUrl, "utf8");
    const create = sql.slice(
      sql.indexOf("create function public.create_export_job"),
      sql.indexOf("revoke all on function public.create_export_job"),
    );

    expect(create).toContain("p_ip_hash text");
    expect(create).toContain("timezone('UTC', now())");
    expect(create).toContain("g.plan in ('starter', 'scale', 'scale_pack', 'subscription', 'pro_49')");
    expect(create).toContain("if v_is_free then");
    expect(create.indexOf("if v_is_free then"))
      .toBeLessThan(create.indexOf("invalid export IP hash"));
    expect(create).toMatch(/daily_export_ip_usage[\s\S]*?for update/i);
    expect(create).toMatch(/if v_daily_count >= 3 then[\s\S]*?daily export limit reached/i);
    expect(create.indexOf("export_count = export_count + 1"))
      .toBeLessThan(create.indexOf("reserve_export_rows"));
    expect(create.indexOf("reserve_export_rows"))
      .toBeLessThan(create.indexOf("insert into public.export_jobs"));
  });
});
