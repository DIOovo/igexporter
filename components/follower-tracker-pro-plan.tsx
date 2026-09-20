"use client";

import { SpinnerGap, WarningCircle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

import { PricingCheckoutButton } from "@/components/pricing-checkout-button";
import { SubscriptionManagement } from "@/components/subscription-management";
import type { BillingStatus } from "@/lib/billing/types";
import { isBillingStatus } from "@/lib/export-credits";
import { getFollowerTrackerProCardState } from "@/lib/follower-tracker/pro-plan";

export function FollowerTrackerProPlan() {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadStatus() {
      try {
        const response = await fetch("/api/billing/status", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Billing status unavailable.");
        const payload: unknown = await response.json();
        if (!isBillingStatus(payload)) throw new Error("Billing status invalid.");
        setStatus(payload);
        setUnavailable(false);
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      }
    }

    void loadStatus();
    return () => controller.abort();
  }, []);

  if (!status) {
    return (
      <div aria-live="polite" className="flex min-h-12 items-center gap-2 text-sm text-[var(--muted)]">
        {unavailable ? (
          <>
            <WarningCircle aria-hidden size={17} className="shrink-0" />
            Plan status temporarily unavailable
          </>
        ) : (
          <>
            <SpinnerGap aria-hidden size={17} className="shrink-0 animate-spin" />
            Checking current plan
          </>
        )}
      </div>
    );
  }

  const cardState = getFollowerTrackerProCardState(status);
  if (cardState === "upgrade") {
    return <PricingCheckoutButton plan="subscription" label="Upgrade to Pro" emphasized />;
  }

  return (
    <div aria-live="polite">
      {cardState !== "canceling-subscription" ? (
        <p className="text-sm font-semibold text-[var(--text)]">Current plan: Pro</p>
      ) : null}
      <SubscriptionManagement
        status={status}
        onStatusChange={(subscriptionStatus, billingPeriodEnd) => {
          setStatus((current) => current ? {
            ...current,
            subscriptionStatus,
            billingPeriodEnd,
          } : current);
        }}
      />
    </div>
  );
}
