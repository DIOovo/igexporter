"use client";

import { useEffect, useState } from "react";

import { PricingCheckoutButton } from "@/components/pricing-checkout-button";
import { isProPlan, paidPlans } from "@/lib/pricing";

export function FollowerTrackerCta() {
  const [isPro, setIsPro] = useState<boolean | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadStatus() {
      try {
        const response = await fetch("/api/billing/status", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const payload: unknown = await response.json();
        const plan = payload && typeof payload === "object" && "plan" in payload
          ? (payload as { plan?: unknown }).plan
          : null;
        if (isProPlan(plan)) setIsPro(true);
        else setIsPro(false);
      } catch {
        // Billing status is best effort; the CTA falls back to the free state.
      }
    }
    void loadStatus();
    return () => controller.abort();
  }, []);

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex flex-wrap items-center justify-center gap-3">
        {isPro ? (
          <a
            href="#follower-tracker-handle"
            className="focus-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[var(--accent)] px-7 py-3.5 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]"
          >
            Track another account
          </a>
        ) : (
          <div className="min-w-[16rem]">
            <PricingCheckoutButton plan="pro_49" label={`Upgrade to Pro — ${paidPlans.pro_49.priceLabel}`} emphasized />
          </div>
        )}
        <a
          href="#follower-tracker-handle"
          className="focus-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--surface)] px-7 py-3.5 font-semibold text-[var(--text)] transition hover:border-[var(--accent)] active:scale-[0.98]"
        >
          Try it free
        </a>
      </div>
      <p className="text-sm text-[var(--muted)]">
        No app · No Instagram login · CSV snapshot export on Pro
      </p>
    </div>
  );
}
