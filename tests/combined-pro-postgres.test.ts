import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("grants both Pro benefits once, preserves paid Export rules, and renews or cancels together", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    const migrations = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(file, migrations), "utf8"));
    }
    const subject = randomUUID();
    const restoredSubject = randomUUID();
    const checkoutId = randomUUID();
    const orderId = "ORD_bundle_regression";
    const emailHmac = "a".repeat(64);
    const reserveCheckout = (id = checkoutId, subjectId = subject) =>
      db.query("select public.create_bundle_checkout_reference($1,'prod',$2)", [subjectId, id]);
    await db.query("select public.ensure_billing_subject($1), public.ensure_billing_subject($2)", [subject, restoredSubject]);
    await reserveCheckout();
    await expect(reserveCheckout(randomUUID())).rejects.toThrow(/checkout already pending/);
    await db.query(`
      insert into public.orders(provider,provider_order_id,checkout_reference_id,billing_subject_id,product_key,billing_type,status,currency,amount)
      values ('waffo',$1,$2,$3,'pro_bundle','monthly','active','USD','49.00')
    `, [orderId, checkoutId, subject]);

    const sync = (
      status: string,
      start: string | null,
      end: string | null,
      timestamp: string,
      grant: boolean,
      subjectId = subject,
    ) => db.query<{ granted: boolean }>(
      "select public.sync_bundle_subscription($1,$2,$3,$4,$5,$6,$7,25000,5000) granted",
      [subjectId, orderId, status, start, end, timestamp, grant],
    );

    const firstStart = new Date(Date.now() - 32 * 86_400_000).toISOString();
    const secondStart = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const secondEnd = new Date(Date.now() + 28 * 86_400_000).toISOString();
    const eventAt = new Date().toISOString();

    await expect(sync("active", firstStart, secondStart, firstStart, true, restoredSubject))
      .rejects.toThrow(/membership order identity conflict/);
    expect((await sync("active", firstStart, secondStart, firstStart, true)).rows[0].granted).toBe(true);
    expect((await sync("active", firstStart, secondStart, firstStart, true)).rows[0].granted).toBe(false);
    expect((await sync("active", secondStart, secondEnd, secondStart, true)).rows[0].granted).toBe(true);
    expect((await sync("active", firstStart, secondStart, firstStart, true)).rows[0].granted).toBe(false);
    await expect(reserveCheckout(randomUUID())).rejects.toThrow(/subscription already exists/);

    await db.query("select public.find_or_create_billing_customer($1,$2)",
      [emailHmac, restoredSubject]);
    await db.query("select public.verify_and_merge_billing_subject($1,$2)", [subject, emailHmac]);
    const trackingStatus = () => db.query<{ status: { capacity_limit: number; status: string | null } }>(
      "select public.tracking_entitlement_status($1) status", [restoredSubject],
    );
    expect((await trackingStatus()).rows[0].status).toMatchObject({ capacity_limit: 5_000, status: "active" });
    const balance = () => db.query<{ remaining_rows: number }>(
      "select remaining_rows from public.billing_row_balance($1)", [restoredSubject],
    );
    expect((await balance()).rows[0].remaining_rows).toBe(25_200);
    const grantCount = await db.query<{ count: number }>(
      "select count(*)::int as count from public.entitlement_grants where billing_subject_id=$1 and plan='pro_49'",
      [restoredSubject],
    );
    expect(grantCount.rows[0].count).toBe(2);

    // A paid bundle does not increment the Free IP counter or take Free rows first.
    await db.query("select public.create_export_job($1,$2,$3,'public_handle',300,6,$4)",
      [restoredSubject, randomUUID(), randomUUID(), "a".repeat(64)]);
    expect((await db.query<{ count: number }>("select count(*)::int as count from public.daily_export_ip_usage")).rows[0].count).toBe(0);
    await sync("canceling", null, null, eventAt, false, restoredSubject);
    await sync("active", secondStart, secondEnd, secondStart, true, restoredSubject);
    expect((await trackingStatus()).rows[0].status).toMatchObject({ capacity_limit: 5_000, status: "canceling" });
    await sync("canceled", null, null, new Date(Date.now() + 1_000).toISOString(), false, restoredSubject);
    expect((await trackingStatus()).rows[0].status).toMatchObject({ capacity_limit: 0, status: null });
    expect((await balance()).rows[0].remaining_rows).toBe(24_900);
  } finally {
    await db.close();
  }
}, 60_000);
