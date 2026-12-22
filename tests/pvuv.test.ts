import { afterEach, describe, expect, it, vi } from "vitest";
import { deliverAnalyticsEvent, eventId, paymentEvent, subjectId, validVisitor } from "@/lib/pvuv/core";
import { checkoutAnalytics, reportExportJob, reportPayment } from "@/lib/pvuv/server";
import { trackPvuv } from "@/lib/pvuv/client";
import type { InternalExportJob } from "@/lib/export-jobs/types";
import type { VerifiedWaffoEvent } from "@/lib/waffo/webhook";
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const purchase = { type: "order.completed", mode: "prod", orderId: "order1", subject: "private-billing-id", plan: "starter", amount: "19.00", total: "20.90", currency: "USD", paymentStatus: "succeeded", visitor: "visitor_1" };
function enable() { vi.stubEnv("PVUV_SITE", "u5rUJwf8"); vi.stubEnv("PVUV_INGEST_TOKEN", "ingest-test"); vi.stubEnv("IGEXPORTER_CLOUDFLARE", "1"); }
function capture() {
  const events: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => { events.push(...JSON.parse(String(init?.body)).events); return Response.json({ accepted: 1, rejected: [] }); }));
  return events;
}
describe("IG Exporter PVUV", () => {
  it("keeps public site ID separate from opaque business identities and bounded event IDs", () => {
    expect(subjectId(purchase.subject)).not.toContain(purchase.subject);
    expect(subjectId(purchase.subject)).toBe(subjectId(purchase.subject));
    expect(eventId("unfollower_baseline_ready", "job")).toHaveLength(64);
    expect(validVisitor("invalid id!")).toBeUndefined(); expect(validVisitor("visitor_1")).toBe("visitor_1");
  });
  it("records actual display money including tax, never catalog substitutions or invalid values", () => {
    expect(paymentEvent(purchase)).toMatchObject({ name: "purchase", revenue: 20.9, currency: "USD" });
    for (const total of ["-1", "NaN", "0", "2.999", "1e6"]) expect(paymentEvent({ ...purchase, total })).toBeNull();
    expect(paymentEvent({ ...purchase, mode: "test" })).toBeNull();
    expect(paymentEvent({ ...purchase, currency: "GBP" })).toBeNull();
    expect(paymentEvent({ ...purchase, paymentStatus: "failed" })).toBeNull();
  });
  it("subscription state notifications never invent revenue; captured charges deduplicate by payment ID", () => {
    for (const type of ["subscription.activated", "subscription.renewed", "subscription.recovered", "subscription.plan_changed"]) expect(paymentEvent({ ...purchase, type })).toBeNull();
    const charge = { ...purchase, type: "subscription.payment_succeeded", paymentId: "charge1", paymentStatus: undefined };
    const first = paymentEvent(charge)!;
    expect(first.name).toBe("purchase");
    expect(paymentEvent({ ...charge, logicalEventId: "another-delivery" })?.id).toBe(first.id);
    expect(paymentEvent({ ...charge, paymentId: "charge2" })?.id).not.toBe(first.id);
    expect(paymentEvent({ ...charge, paymentId: undefined })).toBeNull();
  });
  it("refund confirmation carries no invented amount or positive revenue", () => {
    const refund = paymentEvent({ ...purchase, type: "refund.succeeded", refundStatus: "succeeded", logicalEventId: "refund1" });
    expect(refund?.name).toBe("refund_confirmed"); expect(refund?.revenue).toBeUndefined(); expect(refund?.props).toEqual({ plan: "starter" });
  });
  it("only a validated visitor ID and opt-out flag enter provider metadata", () => {
    expect(checkoutAnalytics(new Request("https://igfollowerexporter.com/", { headers: { cookie: "_pv_id=bad value; igexporter_analytics_optout=1" } }))).toEqual({ pvuv_excluded: "1" });
  });
  it("retries the identical ID and treats collector deduplication as successful delivery", async () => {
    const bodies: string[] = [];
    const ok = await deliverAnalyticsEvent(paymentEvent(purchase)!, { site: "u5rUJwf8", token: "test", fetcher: async (_url, init) => { bodies.push(String(init?.body)); return bodies.length === 1 ? new Response("", { status: 503 }) : Response.json({ duplicate: 1, rejected: [] }); } });
    expect(ok).toBe(true); expect(bodies).toHaveLength(2); expect(bodies[0]).toBe(bodies[1]);
    expect(await deliverAnalyticsEvent(paymentEvent(purchase)!, { site: "u5rUJwf8", token: "test", fetcher: async () => { throw new Error("offline"); } })).toBe(false);
  });
  it("server export milestones keep full/partial outcomes distinct and never send target or follower data", async () => {
    enable(); const sent = capture();
    const job = { id: "job-private", billingSubjectId: "subject-private", instagramHandle: "DO_NOT_SEND_HANDLE", pagesFetched: 1, creditsUsed: 5, status: "completed", stopReason: "complete" } as InternalExportJob;
    await reportExportJob(job); await reportExportJob(job);
    await reportExportJob({ ...job, id: "partial-job", status: "partial", stopReason: "max_pages" });
    expect(sent.map(e => e.name)).toEqual(["export_processing", "export_success", "export_processing", "export_success", "export_processing", "export_partial"]);
    expect(sent[1].id).toBe(sent[3].id);
    expect(sent[1].props).toMatchObject({ provider_credits: 5 });
    expect(JSON.stringify(sent)).not.toMatch(/DO_NOT_SEND_HANDLE|job-private|subject-private/);
  });
  it("browser trackers exclude server terminal conversions and unapproved properties", () => {
    const pvuv = vi.fn(); vi.stubGlobal("window", { pvuv }); vi.stubGlobal("document", { cookie: "" });
    trackPvuv("export_success", {}); trackPvuv("purchase", {});
    expect(pvuv).not.toHaveBeenCalled();
    trackPvuv("profile_result", { handle: "private", plan: "starter" });
    expect(pvuv).toHaveBeenCalledExactlyOnceWith("event", "profile_result", { plan: "starter" });
  });
  it("internal/test and allowed test-amount payments are excluded from production revenue", async () => {
    enable(); const sent = capture(); vi.stubEnv("WAFFO_ALLOW_TEST_AMOUNT", "true");
    const event = { eventType: "order.completed", mode: "prod", data: { orderId: "o", amount: "1.00", currency: "USD", paymentStatus: "succeeded" } } as VerifiedWaffoEvent;
    await reportPayment(event, "subject", "starter"); expect(sent).toHaveLength(0);
    await reportPayment({ ...event, data: { ...event.data, amount: "19.00", buyerEmail: "test+qa@example.test" } }, "subject", "starter"); expect(sent).toHaveLength(0);
  });
});
