"use client";

import { Database, Rows, SpinnerGap, WarningCircle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

import {
  getExportCreditsPresentation,
  isBillingStatus,
} from "@/lib/export-credits";
import type { BillingStatus } from "@/lib/billing/types";
import { SubscriptionManagement } from "@/components/subscription-management";
import { ExportUpgrade } from "@/components/export-upgrade";
import exportMotion from "@/components/export-motion.module.css";

export function ExportCredits({
  refreshKey = 0,
  targetRows = 1,
  recommendPack = false,
}: {
  refreshKey?: number;
  targetRows?: number;
  recommendPack?: boolean;
}) {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadCredits() {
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
        if (controller.signal.aborted) return;
        setUnavailable(true);
      }
    }

    void loadCredits();
    return () => controller.abort();
  }, [refreshKey]);

  const presentation = status ? getExportCreditsPresentation(status) : null;

  return (
    <section
      aria-labelledby="export-credits-heading"
      aria-live="polite"
      className={`${exportMotion.creditsCard} mt-5 rounded-2xl border border-[var(--line)] bg-linear-to-br from-[var(--accent-soft)] to-[var(--surface)] px-4 py-4 sm:px-5`}
    >
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--accent)]">
            <Rows aria-hidden size={21} weight="duotone" className={exportMotion.creditsRows} />
            <Database aria-hidden size={24} className={exportMotion.creditsDatabase} />
          </span>
          <div className="min-w-0">
            <h2 id="export-credits-heading" className="text-xs font-semibold tracking-wide text-[var(--muted)]">
              Export Credits
            </h2>
            {presentation ? (
              <div className="mt-0.5">
                <p className="font-semibold tabular-nums text-[var(--text)]">
                  {presentation.creditsLabel}
                </p>
                <p className="text-xs tabular-nums text-[var(--muted)]">
                  {presentation.rowsLabel}
                </p>
              </div>
            ) : unavailable ? (
              <p className="mt-0.5 flex items-center gap-1.5 text-sm text-[var(--muted)]">
                <WarningCircle aria-hidden size={16} className="shrink-0" />
                Balance temporarily unavailable
              </p>
            ) : (
              <p className="mt-0.5 flex items-center gap-1.5 text-sm text-[var(--muted)]">
                <SpinnerGap aria-hidden size={16} className="shrink-0 animate-spin" />
                Checking Export Credits balance
              </p>
            )}
          </div>
        </div>
        {presentation?.planLabel ? (
          <p className="shrink-0 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent-strong)] dark:text-[var(--accent)]">
            {presentation.planLabel}
          </p>
        ) : null}
      </div>
      {status?.secondExportTrialExpiresAt && (
        <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
          Your one-time bonus includes 5 Export Credits for up to 50 rows. Unused bonus credits expire on{" "}
          {new Date(status.secondExportTrialExpiresAt).toLocaleDateString("en-US", {
            month: "short", day: "numeric", timeZone: "UTC",
          })} UTC.
        </p>
      )}
      {status && status.remainingRows < targetRows && (
        <ExportUpgrade rowsNeeded={recommendPack ? targetRows - status.remainingRows : undefined} />
      )}
      {status ? (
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
      ) : null}
    </section>
  );
}
