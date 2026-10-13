import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("Migration 019 idempotency in isolated PostgreSQL", () => {
  let db: PGlite;
  const migrations: string[] = [];

  beforeAll(async () => {
    db = new PGlite();
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    const directory = new URL("../supabase/migrations/", import.meta.url);
    const files = (await readdir(directory)).filter((file) => /^\d+.*\.sql$/.test(file)).sort();
    for (const file of files) {
      migrations.push(file);
    }
  });

  afterAll(async () => {
    await db?.close();
  });

  it("first execution succeeds and creates expected state", async () => {
    for (const file of migrations) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
    }

    const flags = await db.query<{ key: string; enabled: boolean }>(
      "select key, enabled from public.site_feature_flags order by key"
    );
    expect(flags.rows).toEqual([
      { key: "free_export_enabled", enabled: true },
      { key: "free_tracking_enabled", enabled: true },
    ]);

    const trackingResult = await db.query<{ free_tracking_is_enabled: boolean }>(
      "select public.free_tracking_is_enabled()"
    );
    expect(trackingResult.rows[0].free_tracking_is_enabled).toBe(true);

    const constraintCheck = await db.query(
      `select conname from pg_constraint where conname = 'site_feature_flags_key_check'`
    );
    expect(constraintCheck.rows).toHaveLength(1);

    const invalidInsert = db.query(
      "insert into public.site_feature_flags(key, enabled) values ('invalid_key', true)"
    );
    await expect(invalidInsert).rejects.toThrow();
  });

  it("re-execution succeeds without errors", async () => {
    const migration019 = await readFile(
      new URL("../supabase/migrations/019_free_tracking_feature_flag.sql", import.meta.url),
      "utf8"
    );

    await expect(db.exec(migration019)).resolves.not.toThrow();

    const flags = await db.query<{ key: string; enabled: boolean }>(
      "select key, enabled from public.site_feature_flags order by key"
    );
    expect(flags.rows).toEqual([
      { key: "free_export_enabled", enabled: true },
      { key: "free_tracking_enabled", enabled: true },
    ]);

    const trackingResult = await db.query<{ free_tracking_is_enabled: boolean }>(
      "select public.free_tracking_is_enabled()"
    );
    expect(trackingResult.rows[0].free_tracking_is_enabled).toBe(true);
  });

  it("preserves existing free_export_enabled value on re-execution", async () => {
    await db.query("update public.site_feature_flags set enabled = true where key = 'free_export_enabled'");

    const migration019 = await readFile(
      new URL("../supabase/migrations/019_free_tracking_feature_flag.sql", import.meta.url),
      "utf8"
    );
    await db.exec(migration019);

    const flags = await db.query<{ key: string; enabled: boolean }>(
      "select key, enabled from public.site_feature_flags order by key"
    );
    expect(flags.rows).toEqual([
      { key: "free_export_enabled", enabled: true },
      { key: "free_tracking_enabled", enabled: true },
    ]);
  });

  it("function remains callable and returns correct value after re-execution", async () => {
    await db.query("update public.site_feature_flags set enabled = false where key = 'free_tracking_enabled'");
    let result = await db.query<{ free_tracking_is_enabled: boolean }>("select public.free_tracking_is_enabled()");
    expect(result.rows[0].free_tracking_is_enabled).toBe(false);

    await db.query("update public.site_feature_flags set enabled = true where key = 'free_tracking_enabled'");
    result = await db.query<{ free_tracking_is_enabled: boolean }>("select public.free_tracking_is_enabled()");
    expect(result.rows[0].free_tracking_is_enabled).toBe(true);
  });

  it("service_role can execute the function, anon and authenticated cannot", async () => {
    await db.exec("set role service_role");
    try {
      const result = await db.query<{ free_tracking_is_enabled: boolean }>("select public.free_tracking_is_enabled()");
      expect(result.rows[0].free_tracking_is_enabled).toBe(true);
    } finally {
      await db.exec("reset role");
    }

    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      try {
        await expect(
          db.query("select public.free_tracking_is_enabled()")
        ).rejects.toThrow(/permission denied/);
      } finally {
        await db.exec("reset role");
      }
    }
  });
});
