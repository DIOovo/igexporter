import { ChartLine, Check, DownloadSimple, UsersThree } from "@phosphor-icons/react/dist/ssr";

import { PricingCheckoutButton } from "@/components/pricing-checkout-button";
import { RestoreAccess } from "@/components/restore-access";
import { BUNDLE_PRO_PLAN, paidPlans, TRACKING_PAID_PLAN_KEYS, trackingPlans } from "@/lib/pricing";
import { isBundleCheckoutEnabled, isWaffoProductConfigured } from "@/lib/waffo/config";

interface TrackingPricingSectionProps {
  id?: string;
  freeHref?: string;
  heading?: string;
  freeEnabled?: boolean;
}

export function TrackingPricingSection({
  id = "tracking-pricing",
  freeHref = "/follower-tracker#follower-tracker-handle",
  heading = "Tracking plans",
  freeEnabled = true,
}: TrackingPricingSectionProps) {
  const free = trackingPlans.tracking_free;
  const bundleEnabled = isBundleCheckoutEnabled();
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
      <div className="max-w-2xl">
        <p className="text-sm font-semibold text-[var(--accent)]">Tracking</p>
        <h2 id={`${id}-heading`} className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{heading}</h2>
        <p className="mt-4 leading-7 text-[var(--muted)]">
          {freeEnabled
            ? "Free count history stays lightweight. Paid plans unlock identity-level comparison and CSV within a Tracking Credits capacity."
            : "Paid plans unlock identity-level comparison and CSV within a Tracking Credits capacity."}
        </p>
        <p className="mt-3 leading-7 text-[var(--muted)]">
          One Tracking plan covers both Follower Tracker and Unfollower Tracker. Your Tracking Credits (1 Credit per 10 monitored followers) are shared across both tools, and the same profile never occupies capacity twice.
        </p>
      </div>
      <div className="mt-10 flex flex-col gap-5">
        {freeEnabled && (
          <article className="flex flex-col gap-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
            <div className="shrink-0 lg:w-44">
              <p className="text-sm font-semibold text-[var(--muted)]">{free.name}</p>
              <p className="mt-2 text-4xl font-semibold tracking-tight">{free.priceLabel}</p>
              <p className="mt-2 text-sm font-medium text-[var(--muted)]">No payment required</p>
            </div>
            <div className="min-w-0 flex-1 lg:border-l lg:border-[var(--line)] lg:pl-8">
              <p className="flex items-start gap-2 font-semibold"><ChartLine aria-hidden className="mt-0.5 shrink-0 text-[var(--accent)]" />{free.capacityLabel}</p>
              <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{free.description}</p>
            </div>
            <a href={freeHref} className="focus-ring inline-flex h-12 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-[var(--line)] px-6 font-semibold transition hover:border-[var(--accent)] active:scale-[0.98]">{free.cta}</a>
          </article>
        )}
        {bundleEnabled ? (
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
            <p className="text-lg font-semibold">Identity-level tracking is included with Pro Membership</p>
            <a href={`/pricing#export-pack-${BUNDLE_PRO_PLAN}`} className="focus-ring mt-3 inline-flex font-semibold text-[var(--accent)]">
              View Pro Membership — {paidPlans[BUNDLE_PRO_PLAN].priceLabel}
            </a>
          </div>
        ) : <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {TRACKING_PAID_PLAN_KEYS.map((key) => {
            const plan = trackingPlans[key];
            const configured = isWaffoProductConfigured(key);
            return (
              <article key={key} className={`relative flex min-h-full flex-col rounded-2xl border bg-[var(--surface)] p-6 sm:p-7 ${plan.recommended ? "border-[var(--accent)]" : "border-[var(--line)]"}`}>
                {plan.recommended && <p className="absolute right-4 top-4 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent-strong)] dark:text-[var(--accent)]">Most Popular</p>}
                <p className="max-w-[9rem] text-sm font-semibold text-[var(--muted)]">{plan.name}</p>
                <p className="mt-5 text-4xl font-semibold tracking-tight">{plan.priceLabel}</p>
                <p className="mt-2 text-sm text-[var(--muted)]">{plan.billing === "weekly" ? "Weekly subscription" : plan.billing === "yearly" ? "Yearly subscription" : "Monthly subscription"}</p>
                <div className="my-6 h-px bg-[var(--line)]" />
                <p className="flex items-start gap-2 font-semibold"><UsersThree aria-hidden className="mt-0.5 shrink-0 text-[var(--accent)]" />{plan.capacityLabel}</p>
                <ul className="mt-4 space-y-2 text-sm leading-6 text-[var(--muted)]">
                  <li className="flex gap-2"><Check aria-hidden className="mt-1 shrink-0 text-[var(--accent)]" />Identity-level comparison</li>
                  <li className="flex gap-2"><DownloadSimple aria-hidden className="mt-1 shrink-0 text-[var(--accent)]" />CSV and snapshot history</li>
                </ul>
                <p className="mt-4 flex-1 text-sm leading-6 text-[var(--muted)]">{plan.description}</p>
                <div className="mt-7"><PricingCheckoutButton plan={key} label={plan.cta} emphasized={plan.recommended} unavailable={!configured} /></div>
              </article>
            );
          })}
        </div>}
      </div>
      <p className="mt-6 text-sm leading-6 text-[var(--muted)]">
        Tracking Credits are occupied by the combined current follower count of your actively monitored profiles (10 followers per Credit) and released when you stop tracking a profile. They are not spent per snapshot. Manual identity-level refreshes are available at least 24 hours apart.
      </p>
      <div id="tracking-restore-access" className="mt-5 scroll-mt-24 text-center text-sm leading-6 text-[var(--muted)]"><span>Already purchased?</span> <RestoreAccess /></div>
    </section>
  );
}
