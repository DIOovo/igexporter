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

it("replaces monthly at renewal and makes only one annual credit window spendable at a time", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    const migrations = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(file, migrations), "utf8"));
    }
    const subject = randomUUID();
    const monthlyCheckout = randomUUID();
    const annualCheckout = randomUUID();
    const annualOrder = "ORD_annual_membership";
    const monthlyOrder = "ORD_monthly_membership";
    await db.query("select public.ensure_billing_subject($1)", [subject]);
    const createAnnual = async () => (await db.query<{ origin: string | null }>(
      "select public.create_annual_membership_checkout($1,'prod',$2) origin", [subject, annualCheckout],
    )).rows[0].origin;
    const saveOrder = (orderId: string, checkoutId: string, plan: string, period: string, amount: number) => db.query(
      "insert into public.orders(provider,provider_order_id,checkout_reference_id,billing_subject_id,product_key,billing_type,status,currency,amount) values ('waffo',$1,$2,$3,$4,$5,'active','USD',$6)",
      [orderId,checkoutId,subject,plan,period,amount],
    );
    const timestamp = await db.query<{ start: string; end: string }>(
      "select (now()+interval '7 days')::text start, (now()+interval '7 days 1 year')::text end",
    );
    const { start, end } = timestamp.rows[0];
    await db.query("select public.create_bundle_checkout_reference($1,'prod',$2)", [subject, monthlyCheckout]);
    await saveOrder(monthlyOrder, monthlyCheckout, "pro_bundle", "monthly", 49);
    await db.query("select public.sync_bundle_subscription($1,$2,'active',$3::timestamptz-interval '1 month',$3,now(),true,25000,5000)",
      [subject, monthlyOrder, start]);
    await db.query("update public.checkout_references set status='completed' where id=$1", [monthlyCheckout]);
    expect(await createAnnual()).toBe(monthlyOrder);
    await expect(createAnnual()).rejects.toThrow(/checkout already pending/);
    await saveOrder(annualOrder, annualCheckout, "pro_bundle_annual", "yearly", 500);
    const sync = (status: string, beginning: string | null, finish: string | null, grant: boolean, change: boolean, at: string) => db.query<{ granted: boolean }>(
      "select public.sync_annual_membership($1,$2,$3,$4,$5,$6,$7,25000,5000,$8) granted",
      [subject,annualOrder,status,beginning,finish,at,grant,change],
    );
    await expect(sync("active", start, end, true, false, start)).rejects.toThrow(/does not match checkout/);
    expect((await sync("active", start, end, true, true, start)).rows[0].granted).toBe(true);
    expect((await sync("active", start, end, true, true, start)).rows[0].granted).toBe(false);
    const grants = await db.query<{ id: string; rows_total: number; contiguous: boolean }>(`
      select g.id,g.rows_total,lag(billing_period_end,1,billing_period_start)
        over (order by billing_period_start) = billing_period_start as contiguous
      from public.entitlement_grants g join public.orders o on o.id=g.source_order_id
      where o.provider_order_id=$1 order by billing_period_start
    `, [annualOrder]);
    expect(grants.rows).toHaveLength(12);
    expect(grants.rows.every(g => g.rows_total === 25000 && g.contiguous)).toBe(true);
    // Move the local test clock relative to the grants to exercise the ordinary balance RPC.
    await db.query(`
      update public.entitlement_grants g set
      billing_period_start=billing_period_start-interval '8 days',
      billing_period_end=billing_period_end-interval '8 days'
      from public.orders o where g.source_order_id=o.id and o.provider_order_id in ($1,$2)
    `, [monthlyOrder,annualOrder]);
    const balance = () => db.query<{ remaining_rows: number }>("select remaining_rows from public.billing_row_balance($1)", [subject]);
    expect((await balance()).rows[0].remaining_rows).toBe(25200);
    const statuses = await db.query<{ product_key: string; status: string }>(
      "select product_key,status from public.subscriptions where billing_subject_id = $1 order by product_key", [subject],
    );
    expect(statuses.rows).toEqual([
      { product_key: "pro_bundle", status: "canceled" }, { product_key: "pro_bundle_annual", status: "active" },
    ]);
    const canceledAt = await db.query<{ ts: string }>("select (now()-interval '1 second')::text ts");
    // Model a provider cancellation before a paid year's end after setting the test's event clock.
    await db.query("update public.subscriptions set bundle_state_at=now()-interval '2 seconds' where provider_subscription_id=$1", [annualOrder]);
    await sync("canceled", null, null, false, false, canceledAt.rows[0].ts);
    expect((await balance()).rows[0].remaining_rows).toBe(200);
  } finally {
    await db.close();
  }
}, 60_000);

it("initializes and renews an annual membership without creating overlapping monthly windows", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    const migrations = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(file, migrations), "utf8"));
    }
    const subject = randomUUID(), checkout = randomUUID();
    await db.query("select public.ensure_billing_subject($1)", [subject]);
    expect((await db.query<{ origin: string | null }>("select public.create_annual_membership_checkout($1,'prod',$2) origin",
      [subject,checkout])).rows[0].origin).toBeNull();
    await db.query(`insert into public.orders(provider,provider_order_id,checkout_reference_id,billing_subject_id,product_key,billing_type,status,currency,amount)
      values ('waffo','ORD_annual_direct',$1,$2,'pro_bundle_annual','yearly','active','USD','500')`, [checkout,subject]);
    const sync = (start: string, end: string) => db.query<{ granted: boolean }>(
      "select public.sync_annual_membership($1,'ORD_annual_direct','active',$2,$3,$2,true,25000,5000,false) granted", [subject,start,end],
    );
    expect((await sync("2026-01-31T00:00:00Z", "2027-01-31T00:00:00Z")).rows[0].granted).toBe(true);
    await expect(sync("2026-12-31T00:00:00Z", "2027-12-31T00:00:00Z")).rejects.toThrow(/overlaps/);
    expect((await sync("2027-01-31T00:00:00Z", "2028-01-31T00:00:00Z")).rows[0].granted).toBe(true);
    expect((await sync("2027-01-31T00:00:00Z", "2028-01-31T00:00:00Z")).rows[0].granted).toBe(false);
    const windows = await db.query<{ count: number; shortest: number }>(`
      select count(*)::int count,min(extract(day from (billing_period_end-billing_period_start)))::int shortest
        from public.entitlement_grants where billing_subject_id=$1 and plan='pro_49'
    `, [subject]);
    expect(windows.rows[0]).toEqual({ count: 24, shortest: 28 });
  } finally {
    await db.close();
  }
}, 60_000);
