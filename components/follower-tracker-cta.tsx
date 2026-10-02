"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

export function FollowerTrackerCta() {
  const [isPro, setIsPro] = useState<boolean | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadStatus() {
      try {
        const response = await fetch("/api/tracking/status", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const payload: unknown = await response.json();
        const capacity = payload && typeof payload === "object" && "capacityLimit" in payload
          ? (payload as { capacityLimit?: unknown }).capacityLimit : 0;
        setIsPro(typeof capacity === "number" && capacity > 0);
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
          <Link href="/pricing#tracking-pricing" className="focus-ring inline-flex min-w-[16rem] items-center justify-center rounded-full bg-[var(--accent)] px-7 py-3.5 font-semibold text-white dark:text-[#101512]">View Tracking plans</Link>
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
