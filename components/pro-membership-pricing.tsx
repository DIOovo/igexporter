"use client";

import { useState } from "react";
import { Check, Rows, UsersThree } from "@phosphor-icons/react";

import { PricingCheckoutButton } from "@/components/pricing-checkout-button";
import { formatCredits, rowsToExportCredits } from "@/lib/credits";
import { EXPORT_JOB_DOWNLOAD_HOURS } from "@/lib/export-jobs/constants";
import { BUNDLE_PRO_PLAN, BUNDLE_TRACKING_CAPACITY, formatExportUnitPrice, paidPlans } from "@/lib/pricing";

const monthlyPlan = paidPlans[BUNDLE_PRO_PLAN];
const monthsPerYear = 12;
const annualPrice = 500;
const monthlyAnnualTotal = monthlyPlan.price * monthsPerYear;
const annualSavings = monthlyAnnualTotal - annualPrice;
const annualSavingsPercent = Math.round(100 * annualSavings / monthlyAnnualTotal);
const billingPeriods = ["Annual", "Monthly"] as const;
type BillingPeriod = (typeof billingPeriods)[number];

export function ProMembershipPricing() {
  const [period, setPeriod] = useState<BillingPeriod>("Annual");
  const isAnnual = period === "Annual";
  const exportUnitPrice = isAnnual
    ? formatExportUnitPrice(annualPrice, monthlyPlan.rows * monthsPerYear)
    : formatExportUnitPrice(monthlyPlan.price, monthlyPlan.rows);

  return (
    <article
      id={`export-pack-${BUNDLE_PRO_PLAN}`}
      aria-labelledby="membership-pricing-title"
      className="grid scroll-mt-24 overflow-hidden rounded-[1.75rem] border border-[var(--accent)] bg-[var(--surface)] shadow-[0_18px_55px_-40px_var(--accent)] md:grid-cols-2"
    >
      <div className="bg-[linear-gradient(135deg,var(--surface-strong),var(--surface))] p-6 sm:p-8 lg:p-10">
        <h3 id="membership-pricing-title" className="text-2xl font-bold tracking-tight sm:text-3xl">{monthlyPlan.name}</h3>
        <div role="group" aria-label="Billing period" className="mt-5 inline-flex max-w-full gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-1">
          {billingPeriods.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === period}
              onClick={() => setPeriod(option)}
              className="focus-ring min-h-10 rounded-lg px-3 text-sm font-semibold text-[var(--muted)] transition-colors hover:text-[var(--text)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--text)] sm:px-4"
            >
              {option}
            </button>
          ))}
        </div>
        <div aria-live="polite" className="mt-6">
          <p className="flex flex-wrap items-baseline gap-x-2 font-semibold tabular-nums">
            <span className="text-5xl tracking-tight sm:text-6xl">${isAnnual ? annualPrice : monthlyPlan.price}</span>
            <span className="text-base text-[var(--muted)]">/ {isAnnual ? "year" : "month"}</span>
          </p>
          {isAnnual ? (
            <>
              <p className="mt-2 text-sm font-semibold text-[var(--text)]">US${annualPrice} billed once a year</p>
              <p className="mt-2 text-sm font-semibold leading-6 text-[var(--accent-strong)]">
                Save ${annualSavings} ({annualSavingsPercent}%) vs. ${monthlyAnnualTotal} paid monthly
              </p>
              <p className="mt-1 text-sm text-[var(--muted)]">Equivalent to ${(annualPrice / monthsPerYear).toFixed(2)} per month</p>
            </>
          ) : (
            <p className="mt-2 text-sm font-semibold text-[var(--text)]">US${monthlyPlan.price} billed monthly</p>
          )}
        </div>
        <div className="mt-6 max-w-xs">
          {isAnnual ? (
            <>
              <p className="mb-3 text-sm text-[var(--muted)]">Annual checkout is not available yet.</p>
              <button
                type="button"
                onClick={() => setPeriod("Monthly")}
                className="focus-ring inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold hover:border-[var(--accent)]"
              >
                See monthly plan
              </button>
            </>
          ) : (
            <PricingCheckoutButton plan={monthlyPlan.key} label="Continue to monthly checkout" emphasized />
          )}
        </div>
      </div>
      <div className="flex flex-col justify-center border-t border-[var(--line)] p-6 sm:p-8 md:border-l md:border-t-0 lg:p-10">
        <dl className="space-y-5">
          <div>
            <dt className="flex items-center gap-2 text-sm font-semibold text-[var(--muted)]">
              <Rows aria-hidden size={20} weight="duotone" className="shrink-0 text-[var(--accent)]" /> Export allowance
            </dt>
            <dd className="mt-1.5 text-xl font-bold tracking-tight tabular-nums">Up to {monthlyPlan.rows.toLocaleString("en-US")} rows/month</dd>
            <dd className="mt-1 text-sm leading-6 text-[var(--muted)]">
              {formatCredits(rowsToExportCredits(monthlyPlan.rows))} Export Credits/month · {exportUnitPrice} per 1,000 rows at full usage
              {isAnnual && " (based on the same monthly allowance)"}
            </dd>
          </div>
          <div>
            <dt className="flex items-center gap-2 text-sm font-semibold text-[var(--muted)]">
              <UsersThree aria-hidden size={20} weight="duotone" className="shrink-0 text-[var(--accent)]" /> Tracking capacity
            </dt>
            <dd className="mt-1.5 text-xl font-bold tracking-tight tabular-nums">Monitor up to {BUNDLE_TRACKING_CAPACITY.toLocaleString("en-US")} followers</dd>
            <dd className="mt-1 text-sm leading-6 text-[var(--muted)]">Across active profiles</dd>
          </div>
        </dl>
        <p className="mt-5 flex items-start gap-2 border-t border-[var(--line)] pt-4 text-sm leading-6 text-[var(--muted)]">
          <Check aria-hidden size={18} weight="bold" className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <span>{monthlyPlan.description} Completed CSV files stay available for {EXPORT_JOB_DOWNLOAD_HOURS} hours.</span>
        </p>
        <div className="mt-3 text-sm leading-6 text-[var(--muted)]">
          <p>Existing subscribers keep their current plan. To switch, finish your current subscription or contact support.</p>
          <p>Questions? Contact support@igfollowerexporter.com.</p>
        </div>
      </div>
    </article>
  );
}
