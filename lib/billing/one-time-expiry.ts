import "server-only";

/** Only checkouts created with this marker opt into the new expiry policy. */
export const ONE_TIME_EXPIRY_POLICY = "12m-v1";

export function oneTimeGrantPeriod(
  marker: string | undefined,
  paymentDate: string | undefined,
): { periodStart: string; periodEnd: string } | null {
  if (marker === undefined) return null; // Pre-policy checkout/replayed webhook.
  if (marker !== ONE_TIME_EXPIRY_POLICY) throw new Error("Unknown one-time entitlement policy.");
  const dateOnly = paymentDate !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(paymentDate);
  const instant = paymentDate !== undefined && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(paymentDate);
  if (!paymentDate || (!dateOnly && !instant)) {
    throw new Error("Verified Waffo payment date is required for expiring grants.");
  }
  const start = new Date(paymentDate);
  if (!Number.isFinite(start.getTime()) || (dateOnly && start.toISOString().slice(0, 10) !== paymentDate)) {
    throw new Error("Verified Waffo payment date is invalid.");
  }
  const year = start.getUTCFullYear() + 1;
  const month = start.getUTCMonth();
  const day = Math.min(start.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  const end = new Date(start);
  end.setUTCDate(1);
  end.setUTCFullYear(year, month, day);
  return { periodStart: start.toISOString(), periodEnd: end.toISOString() };
}
