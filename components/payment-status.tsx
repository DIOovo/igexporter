"use client";

import { CheckCircle, SpinnerGap, WarningCircle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

import type { BillingStatus } from "@/lib/billing/types";

const MAX_POLLS = 12;
const POLL_INTERVAL_MS = 2_500;

export function PaymentStatus() {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;

    async function poll() {
      attempts += 1;
      try {
        const response = await fetch("/api/billing/status", { cache: "no-store" });
        if (!response.ok) throw new Error("status unavailable");
        const next = await response.json() as BillingStatus;
        if (cancelled) return;
        setStatus(next);
        setUnavailable(false);
        if (next.paymentProcessing && attempts < MAX_POLLS) {
          timeout = setTimeout(poll, POLL_INTERVAL_MS);
        }
      } catch {
        if (cancelled) return;
        if (attempts < MAX_POLLS) timeout = setTimeout(poll, POLL_INTERVAL_MS);
        else setUnavailable(true);
      }
    }

    void poll();
    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
    };
  }, []);

  if (status?.paymentConfirmed) {
    return (
      <div className="mt-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5" role="status">
        <div className="flex items-center gap-3 font-semibold">
          <CheckCircle aria-hidden size={22} weight="fill" className="text-[var(--accent)]" />
          Allowance available
        </div>
        <p className="mt-2 text-[var(--muted)]">
          {status.remainingRows.toLocaleString()} follower rows remaining on your {status.plan} allowance.
        </p>
      </div>
    );
  }

  if (status && !status.paymentProcessing) {
    return (
      <div className="mt-7 flex items-start gap-3 rounded-2xl border border-[var(--line)] p-5 text-[var(--muted)]" role="status">
        <WarningCircle aria-hidden size={22} className="mt-0.5 shrink-0" />
        No verified payment is attached to this browser yet. If you just paid, keep this page open while the signed webhook arrives.
      </div>
    );
  }

  if (unavailable) {
    return (
      <div className="mt-7 flex items-start gap-3 rounded-2xl border border-[var(--line)] p-5 text-[var(--muted)]" role="status">
        <WarningCircle aria-hidden size={22} className="mt-0.5 shrink-0" />
        We could not confirm the payment yet. Your allowance will appear automatically after the verified webhook is processed.
      </div>
    );
  }

  return (
    <div className="mt-7 flex items-center gap-3 rounded-2xl border border-[var(--line)] p-5" role="status">
      <SpinnerGap aria-hidden size={22} className="animate-spin text-[var(--accent)]" />
      Payment received. We&apos;re confirming your purchase…
    </div>
  );
}
