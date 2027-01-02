import { Check, Clock, Export, Rows } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import Link from "next/link";

import { PricingCheckoutButton } from "@/components/pricing-checkout-button";
import { RestoreAccess } from "@/components/restore-access";
import { EXPORT_JOB_DOWNLOAD_HOURS } from "@/lib/export-jobs/constants";
import { BUNDLE_PRO_PLAN, BUNDLE_TRACKING_CAPACITY, formatExportUnitPrice, ONE_TIME_EXPORT_PLAN_KEYS, paidPlans, PUBLIC_PAID_PLAN_KEYS } from "@/lib/pricing";
import { isBundleCheckoutEnabled } from "@/lib/waffo/config";
import { getFreeExportEnabled } from "@/lib/free-export";

interface PricingSectionProps {
  freeHref?: string;
  freeLabel?: string;
  freeFeatures?: ReactNode;
  oneTimePaymentNote?: ReactNode;
  proFeatures?: ReactNode;
  proAction?: ReactNode;
  showAllPlansLink?: boolean;
  plansSupportingText?: string;
  includeFreeTracking?: boolean;
  membershipOffer?: ReactNode;
}

export async function PricingSection({
  freeHref = "#instagram-handle",
  freeLabel = "Try for free",
  freeFeatures,
  oneTimePaymentNote,
  proFeatures,
  proAction,
  showAllPlansLink = true,
  plansSupportingText,
  includeFreeTracking = false,
  membershipOffer,
}: PricingSectionProps = {}) {
  const freeExportEnabled = await getFreeExportEnabled();
  const bundleEnabled = isBundleCheckoutEnabled();
  const planKeys = bundleEnabled
    ? membershipOffer ? ONE_TIME_EXPORT_PLAN_KEYS : [...ONE_TIME_EXPORT_PLAN_KEYS, BUNDLE_PRO_PLAN]
    : PUBLIC_PAID_PLAN_KEYS;
  return (
    <section
      id="pricing"
      aria-labelledby="pricing-heading"
      className={`mx-auto max-w-[1200px] px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8 lg:pb-20 ${membershipOffer ? "pt-7 sm:pt-9" : "pt-14 sm:pt-16 lg:pt-20"}`}
    >
      <div className="max-w-2xl">
        <h2 id="pricing-heading" className={`font-semibold tracking-tight ${membershipOffer ? "text-xl sm:text-2xl" : "text-3xl sm:text-4xl"}`}>
          {bundleEnabled ? "Export and track with one Pro membership" : "Simple pricing for every export"}
        </h2>
        {!membershipOffer && <p className="mt-4 max-w-xl leading-7 text-[var(--muted)]">
          {bundleEnabled
            ? "Buy a one-time export pack or get monthly exports and identity-level follower tracking in one subscription."
            : freeExportEnabled ? "Start free, then choose a one-time export pack or a monthly plan for recurring audience research." : "Choose a one-time export pack or a monthly plan for recurring audience research."}
        </p>}
      </div>

      <div className={`flex flex-col gap-5 ${membershipOffer ? "mt-4 sm:mt-5" : "mt-10"}`}>
        {membershipOffer}
        {(freeExportEnabled || includeFreeTracking) && <article className="flex flex-col gap-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
          <div className="shrink-0 lg:w-44">
            <p className="text-sm font-semibold text-[var(--muted)]">Free</p>
            <p className="mt-2 text-4xl font-semibold tracking-tight">$0</p>
            <p className="mt-2 text-sm font-medium text-[var(--muted)]">No payment required</p>
          </div>
          <div className="min-w-0 flex-1 lg:border-l lg:border-[var(--line)] lg:pl-8">
            {freeExportEnabled && (
              <>
                <p className="flex items-start gap-2 font-semibold">
                  <Rows aria-hidden size={20} weight="duotone" className="mt-0.5 shrink-0 text-[var(--accent)]" />
                  20 Export Credits — Export up to 200 rows
                </p>
                <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
                  Start with 20 free Export Credits (200 follower or following rows). Export public Instagram data to CSV. No payment required. Runs in a mobile browser, so no extension or desktop app is required.
                </p>
                {freeFeatures}
              </>
            )}
            {includeFreeTracking && (
              <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
                View follower-count history for one public profile with the{" "}
                <Link href="/follower-tracker#follower-tracker-handle" className="font-semibold text-[var(--accent)]">Follower Tracker</Link>.
              </p>
            )}
          </div>
          {freeExportEnabled && <a
            href={freeHref}
            className="focus-ring inline-flex h-12 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-[var(--line)] bg-[var(--surface)] px-6 font-semibold transition hover:border-[var(--accent)] active:scale-[0.98]"
          >
            {freeLabel}
          </a>}
        </article>}

        {membershipOffer && <h3 id="export-packs" className="mt-4 scroll-mt-24 text-2xl font-semibold tracking-tight">One-time export packs</h3>}
        {oneTimePaymentNote}
        <div className={`grid gap-5 sm:grid-cols-2 ${membershipOffer ? "lg:grid-cols-3" : "xl:grid-cols-4"}`}>
          {planKeys.map((planKey) => {
            const plan = paidPlans[planKey];
            const preferredPack = Boolean(membershipOffer) && plan.key === "scale";
            return (
              <article
                id={`export-pack-${plan.key}`}
                key={plan.key}
                className={`relative flex min-h-full scroll-mt-24 flex-col rounded-2xl border bg-[var(--surface)] p-6 sm:p-7 ${plan.recommended || preferredPack
                  ? "border-[var(--accent)]"
                  : "border-[var(--line)]"
                }`}
              >
                <div className={`flex flex-wrap items-center gap-2 ${membershipOffer ? "min-h-7" : ""}`}>
                  <p className="max-w-[12rem] text-sm font-semibold text-[var(--muted)]">{plan.name}</p>
                  {preferredPack && <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--text)]">Recommended</span>}
                </div>
                <p className="mt-5 text-4xl font-semibold tracking-tight">{plan.priceLabel}</p>
                <p className="mt-2 text-sm font-medium text-[var(--muted)]">
                  {plan.billing === "monthly" ? "Monthly subscription" : "One-time payment"}
                </p>
                {plan.key === "starter" && !membershipOffer && (
                  <p className="mt-2 self-start rounded-full bg-[var(--surface-strong)] px-3 py-1 text-xs font-semibold text-[var(--text)]">
                    Best for a one-time export
                  </p>
                )}
                <div className="my-6 h-px bg-[var(--line)]" />
                <p className="flex items-start gap-2 font-semibold">
                  <Export aria-hidden size={20} weight="duotone" className="mt-0.5 shrink-0 text-[var(--accent)]" />
                  {plan.allowanceLabel}
                </p>
                {plan.billing === "one_time" && (
                  <p className="mt-3 text-sm font-medium text-[var(--muted)]">Valid for 12 months from purchase</p>
                )}
                {membershipOffer && (
                  <p className="mt-3 rounded-lg bg-[var(--surface-strong)] px-3 py-2 text-sm leading-5 text-[var(--muted)]">
                    <strong className="font-semibold tabular-nums text-[var(--text)]">{formatExportUnitPrice(plan.price, plan.rows)}</strong> per 1,000 rows at full usage
                  </p>
                )}
                {plan.billing === "monthly" && (
                  <p className="mt-3 flex items-start gap-2 text-sm font-semibold">
                    <Clock aria-hidden size={19} weight="duotone" className="mt-0.5 shrink-0 text-[var(--accent)]" />
                    Completed CSV files stay available for {EXPORT_JOB_DOWNLOAD_HOURS} hours
                  </p>
                )}
                <p className="mt-4 flex-1 text-sm leading-6 text-[var(--muted)]">{plan.description}</p>
                {plan.key === BUNDLE_PRO_PLAN && (
                  <p className="mt-4 text-sm font-semibold">
                    Monitor up to {BUNDLE_TRACKING_CAPACITY.toLocaleString("en-US")} followers across active profiles
                  </p>
                )}
                {plan.billing === "monthly" && proFeatures}
                {plan.billing === "monthly" && (
                  <div className="mt-5 border-t border-[var(--line)] pt-4 text-sm leading-6 text-[var(--muted)]">
                    <p>{plan.key === BUNDLE_PRO_PLAN
                      ? "Existing subscribers keep their current plan. To switch, finish your current subscription or contact support."
                      : "Existing Pro subscribers will keep their current plan unless they choose to upgrade. You can upgrade to the new Pro plan at any time."}
                    </p>
                    <p className="mt-2">Questions? Contact support@igfollowerexporter.com.</p>
                  </div>
                )}
                <div className="mt-7">
                  {plan.key === "pro_49" && proAction ? proAction : (
                    <PricingCheckoutButton
                      plan={plan.key}
                      label={plan.cta}
                      emphasized={preferredPack}
                      subtle={plan.key === "starter"}
                    />
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      <p className="mt-6 max-w-3xl text-sm leading-6 text-[var(--muted)]">
        Export Credits are used only when follower records are successfully exported (1 Credit per 10
        rows). Instagram may limit follower-list visibility for some profiles, and rows that cannot
        be delivered do not use your Credits.
      </p>

      <p className="mt-6 flex max-w-3xl items-start gap-2 text-sm leading-6 text-[var(--muted)]">
        <Check aria-hidden size={18} weight="bold" className="mt-0.5 shrink-0 text-[var(--accent)]" />
        No IG Follower Exporter account or Instagram login is required. Pay through Waffo and use your checkout email to restore access later.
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
