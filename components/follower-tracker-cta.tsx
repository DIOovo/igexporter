"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import { capacityToTrackingCredits, formatCredits } from "@/lib/credits";

export function FollowerTrackerCta() {
  const [isPro, setIsPro] = useState<boolean | null>(null);
  const [balance, setBalance] = useState<{ used: number; limit: number } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadStatus() {
      try {
        const response = await fetch("/api/tracking/status", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const payload: unknown = await response.json();
        const status = payload && typeof payload === "object"
          ? payload as { capacityLimit?: unknown; capacityUsed?: unknown }
          : {};
        const capacityLimit = typeof status.capacityLimit === "number" ? status.capacityLimit : 0;
        const capacityUsed = typeof status.capacityUsed === "number" ? status.capacityUsed : 0;
        setIsPro(capacityLimit > 0);
        if (capacityLimit > 0) setBalance({ used: capacityUsed, limit: capacityLimit });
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
            className="focus-ring inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[var(--accent)] px-7 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]"
          >
            Track another account
          </a>
        ) : (
          <Link href="/pricing#tracking-pricing" className="focus-ring inline-flex h-12 min-w-[16rem] items-center justify-center rounded-xl bg-[var(--accent)] px-7 font-semibold text-white dark:text-[#101512]">View Tracking plans</Link>
        )}
        <a
          href="#follower-tracker-handle"
          className="focus-ring inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[var(--line)] bg-[var(--surface)] px-7 font-semibold text-[var(--text)] transition hover:border-[var(--accent)] active:scale-[0.98]"
        >
          Try it free
        </a>
      </div>
      {balance && (
        <p className="text-sm tabular-nums text-[var(--muted)]">
          Tracking Credits: {formatCredits(capacityToTrackingCredits(balance.used))} of {formatCredits(capacityToTrackingCredits(balance.limit))} occupied ({balance.used.toLocaleString()} of {balance.limit.toLocaleString()} monitored followers)
        </p>
      )}
      <p className="text-sm text-[var(--muted)]">
        No app · No Instagram login · CSV snapshot export on Pro
      </p>
    </div>
  );
}
