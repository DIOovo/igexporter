import { paidPlans, trackingPlans } from "@/lib/pricing";
import "server-only";
import { deliverAnalyticsEvent, eventId, paymentEvent, subjectId, validVisitor, type AnalyticsEvent } from "./core";
import type { InternalExportJob } from "@/lib/export-jobs/types";
import type { VerifiedWaffoEvent } from "@/lib/waffo/webhook";
export { eventId, subjectId };
export function visitorId(request: Request) {
  return validVisitor(request.headers.get("cookie")?.match(/(?:^|;\s*)_pv_id=([^;]+)/)?.[1]);
}
export function analyticsEnabled() {
  return process.env.IGEXPORTER_CLOUDFLARE === "1"
    && process.env.PVUV_SITE === "u5rUJwf8"
    && Boolean(process.env.PVUV_INGEST_TOKEN);
}
export function checkoutAnalytics(request: Request): Record<string, string> {
  const visitor = visitorId(request);
  return { ...(visitor ? { pvuv_visitor_id: visitor } : {}), ...(request.headers.get("cookie")?.split(";").some(c => c.trim() === "igexporter_analytics_optout=1") ? { pvuv_excluded: "1" } : {}) };
}
export async function reportEvent(event: AnalyticsEvent | null) {
  if (!event || !analyticsEnabled()) return;
  try {
    if (!await deliverAnalyticsEvent(event, { site: "u5rUJwf8", token: process.env.PVUV_INGEST_TOKEN! })) console.error("[pvuv] delivery failed", event.name, event.id);
  } catch { console.error("[pvuv] unavailable"); }
}
export async function reportAction(request: Request, name: string, key: string, subject?: string, props?: AnalyticsEvent["props"]) {
  const visitor = visitorId(request);
  if (checkoutAnalytics(request).pvuv_excluded === "1" || (!visitor && !subject)) return;
  await reportEvent({ name, id: eventId(name, key), user_id: subject ? subjectId(subject) : undefined, visitor_id: visitor, props });
}
export async function reportExportJob(job: InternalExportJob) {
  if (!analyticsEnabled()) return;
  try {
    const user_id = subjectId(job.billingSubjectId);
    if (job.pagesFetched > 0) await reportEvent({ name: "export_processing", id: eventId("processing", job.id), user_id });
    const names: Record<string, string> = { completed: "export_success", partial: "export_partial", failed: "export_failed", canceled: "export_canceled" };
    const name = names[job.status]; if (!name) return;
    const stop = job.stopReason && /^[a-z_]{1,64}$/.test(job.stopReason) ? job.stopReason : "unknown";
    await reportEvent({ name, id: eventId(name, job.id), user_id, props: {
      status: job.status, stop_reason: stop, provider_credits: job.creditsUsed,
    } });
  } catch { console.error("[pvuv] export analytics unavailable"); }
}
export async function reportPayment(event: VerifiedWaffoEvent, subject: string, plan: string) {
  if (!analyticsEnabled() || event.data.orderMetadata?.pvuv_excluded === "1") return;
  try {
    const catalog = { ...paidPlans, ...trackingPlans };
    const definition = Object.hasOwn(catalog, plan) ? catalog[plan as keyof typeof catalog] : null;
    if (process.env.WAFFO_ALLOW_TEST_AMOUNT === "true" && definition && Number(event.data.amount) !== definition.price) return;
    const email = event.data.buyerEmail?.trim().toLowerCase() ?? "";
    const excluded = `${process.env.ADMIN_EMAILS ?? ""},${process.env.PVUV_EXCLUDED_EMAILS ?? ""}`.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
    if (/^(test|e2e)\+/.test(email) || excluded.includes(email)) return;
    await reportEvent(paymentEvent({ type: event.eventType, mode: event.mode, orderId: event.data.orderId, paymentId: event.data.paymentId, logicalEventId: event.eventId, subject, plan, amount: event.data.amount, total: event.data.total, currency: event.data.currency, paymentStatus: event.data.paymentStatus, refundStatus: event.data.refundStatus, visitor: event.data.orderMetadata?.pvuv_visitor_id }));
  } catch { console.error("[pvuv] payment analytics unavailable"); }
}
