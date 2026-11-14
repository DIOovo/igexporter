"use client";
import { trackPvuv } from "@/lib/pvuv/client";

export function trackFreeExportExperiment(name: "pricing_view" | "pricing_plan_click" | "checkout_start", enabled: boolean, plan?: string) {
  trackPvuv(name, { free_export_enabled: enabled ? "on" : "off", ...(plan ? { plan } : {}) });
  try {
    const plausible = (window as Window & { plausible?: (name: string, options: { props: Record<string, string> }) => void }).plausible;
    plausible?.(name, { props: {
      free_export_enabled: enabled ? "on" : "off",
      ...(plan ? { plan } : {}),
    } });
  } catch {
    // Measurement is best-effort and never blocks checkout.
  }
}
