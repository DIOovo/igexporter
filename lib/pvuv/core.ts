import { createHash } from "node:crypto";
export interface AnalyticsEvent { name: string; id: string; user_id?: string; visitor_id?: string; revenue?: number; currency?: string; props?: Record<string, string | number | boolean>; }
export function eventId(kind: string, ...parts: string[]) {
  const prefix = kind.replace(/[^a-z0-9_-]/gi, "").slice(0, 20) || "event";
  return `${prefix}-${createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 63 - prefix.length)}`;
}
export function subjectId(id: string) { return eventId("igexporter", id); }
export function validVisitor(value: unknown): string | undefined { return typeof value === "string" && /^[A-Za-z0-9_-]{4,128}$/.test(value) ? value : undefined; }
export async function deliverAnalyticsEvent(event: AnalyticsEvent, config: {
  site: string; token: string; fetcher?: typeof fetch;
}): Promise<boolean> {
  const fetcher = config.fetcher ?? fetch;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetcher(`https://api.pvuv.ai/v1/sites/${config.site}/events`, {
        method: "POST", headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
        body: JSON.stringify({ events: [event] }), cache: "no-store", signal: AbortSignal.timeout(1500),
      });
      if (response.ok) {
        const result = await response.json() as { accepted?: number; duplicate?: number; rejected?: unknown[] };
        if ((result.accepted ?? 0) + (result.duplicate ?? 0) > 0 && !result.rejected?.length) return true;
      }
      if (response.status >= 400 && response.status < 500 && response.status !== 429) return false;
    } catch { /* Retry the same event id; never let analytics fail fulfillment. */ }
  }
  return false;
}

export function paymentEvent(input: { type: string; mode: string; orderId: string; paymentId?: string; logicalEventId?: string; subject: string; plan: string; amount: string; total?: string; currency: string; paymentStatus?: string; refundStatus?: string; visitor?: string }): AnalyticsEvent | null {
  if (input.mode !== "prod" || !input.subject || !input.orderId) return null;
  const refund = input.type === "refund.succeeded" && input.refundStatus === "succeeded";
  const charge = input.type === "subscription.payment_succeeded";
  if (!refund && input.type !== "order.completed" && !charge) return null;
  if (!refund && (input.paymentStatus && input.paymentStatus !== "succeeded" || !charge && input.paymentStatus !== "succeeded")) return null;
  if (charge && !input.paymentId) return null; // A status notification is not a uniquely identifiable charge.
  if (refund) return { name: "refund_confirmed", id: eventId("refund", input.logicalEventId ?? input.orderId), user_id: subjectId(input.subject), visitor_id: validVisitor(input.visitor), props: { plan: input.plan } };
  const raw = input.total ?? input.amount;
  if (input.currency !== "USD" || !/^\d+(?:\.\d{1,2})?$/.test(raw) || Number(raw) <= 0 || !Number.isSafeInteger(Math.round(Number(raw) * 100))) return null;
  return { name: "purchase", id: eventId("payment", charge ? input.paymentId! : input.orderId), user_id: subjectId(input.subject), visitor_id: validVisitor(input.visitor), revenue: Number(raw), currency: input.currency, props: { plan: input.plan, billing_type: charge ? "subscription_charge" : "one_time", revenue_basis: "gross_paid" } };
}
