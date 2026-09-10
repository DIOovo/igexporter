import "server-only";

import type { VerifiedWaffoEvent } from "@/lib/waffo/webhook";

export function extractWaffoBuyerEmail(event: VerifiedWaffoEvent): string | null {
  const buyerEmail: unknown = event.data.buyerEmail;
  return typeof buyerEmail === "string" && buyerEmail.trim() ? buyerEmail : null;
}
