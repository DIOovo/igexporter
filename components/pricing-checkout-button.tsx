"use client";
import { exportFunnel } from "@/lib/export-funnel";

import { ArrowRight, SpinnerGap, WarningCircle } from "@phosphor-icons/react";
import { track } from "@vercel/analytics";
import { useRef, useState } from "react";

import type { PurchasablePlan } from "@/lib/pricing";
import { useFreeExportEnabled } from "@/components/free-export-provider";
import { trackFreeExportExperiment } from "@/lib/free-export-analytics";

interface PricingCheckoutButtonProps {
  plan: PurchasablePlan;
  label: string;
  emphasized?: boolean;
  subtle?: boolean;
  unavailable?: boolean;
}

const checkoutErrorMessages: Record<string, string> = {
  INVALID_PLAN: "This plan is not available.",
  PAYMENT_NOT_CONFIGURED: "Checkout is being configured. Please try again later.",
  MEMBERSHIP_ALREADY_EXISTS: "A subscription is already linked to this account. Manage it or contact support before switching to Pro Membership.",
  MEMBERSHIP_CHECKOUT_PENDING: "A subscription checkout is already open. Complete it or try again after it expires.",
  CHECKOUT_CREATION_FAILED: "Checkout could not be created. Please try again.",
};

function trackPricingEvent(
  name: "pricing_plan_click" | "checkout_created" | "checkout_creation_failed",
  plan: PurchasablePlan,
) {
  try {
    track(name, { plan });
  } catch {
    // Payment must never depend on analytics.
  }
}

export function PricingCheckoutButton({
  plan,
  label,
  emphasized = false,
  subtle = false,
  unavailable = false,
}: PricingCheckoutButtonProps) {
  const freeExportEnabled = useFreeExportEnabled();
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const requestInFlightRef = useRef(false);

  async function handleCheckout() {
    if (requestInFlightRef.current || unavailable) return;

    requestInFlightRef.current = true;
    setLoading(true);
    setErrorMessage(null);
    trackPricingEvent("pricing_plan_click", plan);
    trackFreeExportExperiment("pricing_plan_click", freeExportEnabled, plan);

    try {
      trackFreeExportExperiment("checkout_start", freeExportEnabled, plan);
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const payload = await response.json() as {
        checkoutUrl?: unknown;
        error?: { code?: unknown };
      };

      if (!response.ok || typeof payload.checkoutUrl !== "string") {
        const code = typeof payload.error?.code === "string"
          ? payload.error.code
          : "CHECKOUT_CREATION_FAILED";
        throw new Error(checkoutErrorMessages[code] ?? checkoutErrorMessages.CHECKOUT_CREATION_FAILED);
      }

      const checkoutUrl = new URL(payload.checkoutUrl);
      if (checkoutUrl.protocol !== "https:") {
        throw new Error(checkoutErrorMessages.CHECKOUT_CREATION_FAILED);
      }

      trackPricingEvent("checkout_created", plan);
      window.location.assign(checkoutUrl.toString());
      exportFunnel("checkout_opened");
    } catch (error) {
      setErrorMessage(error instanceof Error
        ? error.message
        : checkoutErrorMessages.CHECKOUT_CREATION_FAILED);
      trackPricingEvent("checkout_creation_failed", plan);
      requestInFlightRef.current = false;
      setLoading(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleCheckout}
        disabled={loading || unavailable}
        aria-describedby={errorMessage ? `${plan}-checkout-error` : undefined}
        className={`focus-ring inline-flex h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-5 font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${emphasized
          ? "bg-[var(--accent)] text-white hover:bg-[var(--accent-strong)] dark:text-[#101512]"
          : subtle
            ? "border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-strong)]"
            : "border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]"
        }`}
      >
        {loading
          ? <SpinnerGap aria-hidden size={19} weight="bold" className="animate-spin" />
          : <ArrowRight aria-hidden size={19} weight="bold" />}
        {loading ? "Creating checkout" : unavailable ? "Checkout coming soon" : label}
      </button>
      {errorMessage && (
        <p
          id={`${plan}-checkout-error`}
          role="alert"
          className="mt-3 flex items-start gap-2 text-sm leading-5 text-[var(--danger)]"
        >
          <WarningCircle aria-hidden size={17} weight="fill" className="mt-0.5 shrink-0" />
          {errorMessage}
        </p>
      )}
    </div>
  );
}
