"use client";

import { SpinnerGap } from "@phosphor-icons/react";
import { useState } from "react";

import type { BillingStatus } from "@/lib/billing/types";
import { isProPlan } from "@/lib/pricing";

interface SubscriptionManagementProps {
  status: BillingStatus;
  onStatusChange: (status: "canceling" | "canceled", billingPeriodEnd: string | null) => void;
}

function periodEndLabel(value: string | null): string {
  if (!value) return "the end of your current billing period";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "the end of your current billing period";
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

export function SubscriptionManagement({ status, onStatusChange }: SubscriptionManagementProps) {
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upgrading, setUpgrading] = useState(false);

  if (!isProPlan(status.plan) || !status.subscriptionProductKey || status.subscriptionStatus === "canceled") return null;

  const periodEnd = periodEndLabel(status.billingPeriodEnd);

  async function upgradePro() {
    if (upgrading) return;
    setUpgrading(true);
    setError(null);
    try {
      const response = await fetch("/api/billing/upgrade-pro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const payload: unknown = await response.json();
      if (!response.ok || !payload || typeof payload !== "object" || !("checkoutUrl" in payload)
        || typeof payload.checkoutUrl !== "string") throw new Error("Upgrade unavailable.");
      const url = new URL(payload.checkoutUrl);
      if (url.protocol !== "https:") throw new Error("Invalid upgrade URL.");
      window.location.href = url.toString();
    } catch {
      setError("We could not start your Pro upgrade. Please try again.");
      setUpgrading(false);
    }
  }

  async function cancelSubscription() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/billing/cancel-subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload: unknown = await response.json();
      if (
        !response.ok
        || !payload
        || typeof payload !== "object"
        || !("subscriptionStatus" in payload)
        || (payload.subscriptionStatus !== "canceling" && payload.subscriptionStatus !== "canceled")
      ) {
        throw new Error("Cancellation failed.");
      }

      const billingPeriodEnd = "billingPeriodEnd" in payload
        && (typeof payload.billingPeriodEnd === "string" || payload.billingPeriodEnd === null)
        ? payload.billingPeriodEnd
        : status.billingPeriodEnd;
      onStatusChange(payload.subscriptionStatus, billingPeriodEnd);
      setConfirming(false);
    } catch {
      setError("We could not cancel your subscription. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (status.subscriptionStatus === "canceling") {
    return (
      <div className="mt-4 border-t border-[var(--line)] pt-4">
        <p className="text-sm font-semibold text-[var(--text)]">Cancellation scheduled</p>
        <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
          Your Pro plan will remain active until {periodEnd}. You will not be charged again after this billing period.
        </p>
      </div>
    );
  }

  if (status.subscriptionStatus !== "active") return null;

  return (
    <div className="mt-4 border-t border-[var(--line)] pt-4">
      {status.subscriptionProductKey === "subscription" ? (
        <div className="mb-4 rounded-xl bg-[var(--accent-soft)] p-4">
          <p className="text-sm font-semibold">Legacy Pro · $29/month · 800 Export Credits (8,000 rows)</p>
          <p className="mt-1 text-sm text-[var(--muted)]">Your current plan stays at its existing price unless you choose to upgrade.</p>
          <button type="button" disabled={upgrading} onClick={() => void upgradePro()}
            className="focus-ring mt-3 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {upgrading ? "Opening Waffo confirmation…" : "Upgrade to Pro · $49/month"}
          </button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[var(--text)]">Manage billing</p>
          <p className="mt-1 text-sm text-[var(--muted)]">Next billing date: {periodEnd}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setConfirming(true);
          }}
          className="focus-ring text-sm font-medium text-[var(--muted)] underline-offset-4 transition hover:text-[var(--text)] hover:underline"
        >
          Cancel subscription
        </button>
      </div>

      {error ? <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p> : null}

      {confirming ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/45 px-4" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-subscription-title"
            className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-2xl"
          >
            <h2 id="cancel-subscription-title" className="text-xl font-semibold tracking-tight">
              Cancel your Pro subscription?
            </h2>
            <p className="mt-3 leading-7 text-[var(--muted)]">
              Your Pro plan will remain active until {periodEnd}. After that, your subscription will not renew and your account will return to the Free plan.
            </p>
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirming(false)}
                className="focus-ring rounded-lg border border-[var(--line)] px-5 py-2.5 text-sm font-semibold disabled:opacity-60"
              >
                Keep Pro
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void cancelSubscription()}
                className="focus-ring inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--text)] px-5 py-2.5 text-sm font-semibold text-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? <SpinnerGap aria-hidden size={17} className="animate-spin" /> : null}
                {submitting ? "Canceling" : "Cancel subscription"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
