"use client";
type Props = Record<string, string | number | boolean>;
type Pvuv = ((...args: unknown[]) => void) & { q?: unknown[][] };
const allowed = new Set(["plan", "free_export_enabled", "status", "stop_reason", "error_code", "product_line"]);
const serverOnly = new Set(["export_success", "export_partial", "export_error", "purchase"]);
export function pvuvCall(...args: unknown[]) {
  if (typeof window === "undefined") return;
  try {
    if (document.cookie.split(";").some(x => x.trim() === "igexporter_analytics_optout=1")) return;
    const w = window as Window & { pvuv?: Pvuv };
    if (!w.pvuv) { const stub: Pvuv = (...entry) => { if ((stub.q ??= []).length < 100) stub.q.push(entry); }; stub.q = []; w.pvuv = stub; }
    w.pvuv(...args);
  } catch { /* Non-critical analytics never interrupts an export. */ }
}
export function trackPvuv(name: string, props?: Props) {
  if (serverOnly.has(name)) return;
  const safe: Props = {};
  for (const [key, value] of Object.entries(props ?? {})) if (allowed.has(key) && (typeof value !== "string" || value.length <= 80)) safe[key] = value;
  pvuvCall("event", name, safe);
}
export function refreshAnalyticsIdentity() {
  try { if (typeof window !== "undefined") window.dispatchEvent?.(new Event("igexporter:billing-changed")); } catch {}
}
