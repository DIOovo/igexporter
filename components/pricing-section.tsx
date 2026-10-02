import { Check, Clock, Export, Rows } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import Link from "next/link";

import { PricingCheckoutButton } from "@/components/pricing-checkout-button";
import { RestoreAccess } from "@/components/restore-access";
import { EXPORT_JOB_DOWNLOAD_HOURS } from "@/lib/export-jobs/constants";
import { paidPlans, PUBLIC_PAID_PLAN_KEYS } from "@/lib/pricing";

interface PricingSectionProps {
  freeHref?: string;
  freeLabel?: string;
  freeFeatures?: ReactNode;
  proFeatures?: ReactNode;
  proAction?: ReactNode;
  showAllPlansLink?: boolean;
  plansSupportingText?: string;
}

export function PricingSection({
  freeHref = "#instagram-handle",
  freeLabel = "Try for free",
  freeFeatures,
  proFeatures,
  proAction,
  showAllPlansLink = true,
  plansSupportingText,
}: PricingSectionProps = {}) {
  return (
    <section
      id="pricing"
      aria-labelledby="pricing-heading"
      className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28"
    >
      <div className="max-w-2xl">
        <h2 id="pricing-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Simple pricing for every export
        </h2>
        <p className="mt-4 max-w-xl leading-7 text-[var(--muted)]">
          Start free, then choose a one-time export pack or a monthly plan for recurring audience research.
        </p>
      </div>

      <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <article className="flex min-h-full flex-col rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
          <p className="text-sm font-semibold text-[var(--muted)]">Free</p>
          <p className="mt-5 text-4xl font-semibold tracking-tight">$0</p>
          <p className="mt-2 text-sm font-medium text-[var(--muted)]">No payment required</p>
          <div className="my-6 h-px bg-[var(--line)]" />
          <p className="flex items-start gap-2 font-semibold">
            <Rows aria-hidden size={20} weight="duotone" className="mt-0.5 shrink-0 text-[var(--accent)]" />
            Up to 500 follower rows
          </p>
          <p className="mt-4 flex-1 text-sm leading-6 text-[var(--muted)]">
            Export up to 500 Instagram follower records to CSV for free and try the core IG Follower Exporter workflow.
          </p>
          {freeFeatures}
          <a
            href={freeHref}
            className="focus-ring mt-7 inline-flex w-full items-center justify-center whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 py-3 font-semibold transition hover:border-[var(--accent)] active:scale-[0.98]"
          >
            {freeLabel}
          </a>
        </article>

        {PUBLIC_PAID_PLAN_KEYS.map((planKey) => {
          const plan = paidPlans[planKey];
          return (
            <article
              key={plan.key}
              className={`relative flex min-h-full flex-col rounded-2xl border bg-[var(--surface)] p-6 sm:p-7 ${plan.recommended
                ? "border-[var(--accent)] shadow-[0_18px_60px_var(--shadow)]"
                : "border-[var(--line)]"
              }`}
            >
              {plan.key === "pro_49" && (
                <p className="absolute right-5 top-5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent-strong)] dark:text-[var(--accent)]">
                  Most Popular
                </p>
              )}
              <p className="max-w-[12rem] text-sm font-semibold text-[var(--muted)]">{plan.name}</p>
              <p className="mt-5 text-4xl font-semibold tracking-tight">{plan.priceLabel}</p>
              <p className="mt-2 text-sm font-medium text-[var(--muted)]">
                {plan.billing === "monthly" ? "Monthly subscription" : "One-time payment"}
              </p>
              <div className="my-6 h-px bg-[var(--line)]" />
              <p className="flex items-start gap-2 font-semibold">
                <Export aria-hidden size={20} weight="duotone" className="mt-0.5 shrink-0 text-[var(--accent)]" />
                {plan.allowanceLabel}
              </p>
              {plan.key === "scale_pack" && (
                <p className="mt-3 text-sm font-medium text-[var(--muted)]">Valid for 12 months from purchase</p>
              )}
              {plan.billing === "monthly" && (
                <p className="mt-3 flex items-start gap-2 text-sm font-semibold">
                  <Clock aria-hidden size={19} weight="duotone" className="mt-0.5 shrink-0 text-[var(--accent)]" />
                  Completed CSV files stay available for {EXPORT_JOB_DOWNLOAD_HOURS} hours
                </p>
              )}
              <p className="mt-4 flex-1 text-sm leading-6 text-[var(--muted)]">{plan.description}</p>
              {plan.key === "pro_49" && proFeatures}
              {plan.key === "pro_49" && (
                <div className="mt-5 border-t border-[var(--line)] pt-4 text-sm leading-6 text-[var(--muted)]">
                  <p>
                    Existing Pro subscribers will keep their current plan unless they choose to
                    upgrade. You can upgrade to the new Pro plan at any time.
                  </p>
                  <p className="mt-2">Questions? Contact support@igfollowerexporter.com.</p>
                </div>
              )}
              <div className="mt-7">
                {plan.key === "pro_49" && proAction ? proAction : (
                  <PricingCheckoutButton
                    plan={plan.key}
                    label={plan.cta}
                    subtle={plan.key === "starter"}
                  />
                )}
              </div>
            </article>
          );
        })}
      </div>

      <p className="mt-6 max-w-3xl text-sm leading-6 text-[var(--muted)]">
        Rows are deducted only when follower records are successfully exported. Instagram may
        limit follower-list visibility for some profiles, and unavailable rows are not deducted
        from your allowance.
      </p>

      <p className="mt-6 flex max-w-3xl items-start gap-2 text-sm leading-6 text-[var(--muted)]">
        <Check aria-hidden size={18} weight="bold" className="mt-0.5 shrink-0 text-[var(--accent)]" />
        Paid checkout is handled securely by Waffo. Instagram login credentials are never required.
      </p>

      <div className="mt-5 text-center text-sm leading-6 text-[var(--muted)]">
        <span>Already purchased?</span> <RestoreAccess />
      </div>
      {showAllPlansLink && (
        <div className="mt-5 text-center">
          {plansSupportingText && (
            <p className="mx-auto max-w-2xl text-sm leading-6 text-[var(--muted)]">
              {plansSupportingText}
            </p>
          )}
          <p className={plansSupportingText ? "mt-2" : undefined}>
            <Link href="/pricing" className="focus-ring text-sm font-semibold text-[var(--accent)]">
              See all Export and Tracking plans
            </Link>
          </p>
        </div>
      )}
    </section>
  );
}
