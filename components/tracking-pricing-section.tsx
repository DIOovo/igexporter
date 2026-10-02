import { ChartLine, Check, DownloadSimple, UsersThree } from "@phosphor-icons/react/dist/ssr";

import { PricingCheckoutButton } from "@/components/pricing-checkout-button";
import { RestoreAccess } from "@/components/restore-access";
import { TRACKING_PAID_PLAN_KEYS, trackingPlans } from "@/lib/pricing";
import { isWaffoProductConfigured } from "@/lib/waffo/config";

interface TrackingPricingSectionProps {
  id?: string;
  freeHref?: string;
  heading?: string;
}

export function TrackingPricingSection({
  id = "tracking-pricing",
  freeHref = "/follower-tracker#follower-tracker-handle",
  heading = "Tracking plans",
}: TrackingPricingSectionProps) {
  const free = trackingPlans.tracking_free;
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
      <div className="max-w-2xl">
        <p className="text-sm font-semibold text-[var(--accent)]">Tracking</p>
        <h2 id={`${id}-heading`} className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{heading}</h2>
        <p className="mt-4 leading-7 text-[var(--muted)]">
          Free count history stays lightweight. Paid plans unlock identity-level comparison and CSV within a monitored-follower capacity.
        </p>
        <p className="mt-3 leading-7 text-[var(--muted)]">
          One Tracking plan covers both Follower Tracker and Unfollower Tracker. Your monitored follower capacity is shared across both tools.
        </p>
      </div>
      <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-5">
        <article className="flex min-h-full flex-col rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">
          <p className="text-sm font-semibold text-[var(--muted)]">{free.name}</p>
          <p className="mt-5 text-4xl font-semibold">{free.priceLabel}</p>
          <p className="mt-2 text-sm text-[var(--muted)]">No payment required</p>
          <div className="my-6 h-px bg-[var(--line)]" />
          <p className="flex items-start gap-2 font-semibold"><ChartLine aria-hidden className="mt-0.5 shrink-0 text-[var(--accent)]" />{free.capacityLabel}</p>
          <p className="mt-4 flex-1 text-sm leading-6 text-[var(--muted)]">{free.description}</p>
          <a href={freeHref} className="focus-ring mt-7 inline-flex w-full justify-center rounded-full border border-[var(--line)] px-4 py-3 font-semibold">{free.cta}</a>
        </article>
        {TRACKING_PAID_PLAN_KEYS.map((key) => {
          const plan = trackingPlans[key];
          const configured = isWaffoProductConfigured(key);
          return (
            <article key={key} className={`relative flex min-h-full flex-col rounded-2xl border bg-[var(--surface)] p-6 ${plan.recommended ? "border-[var(--accent)] shadow-[0_18px_60px_var(--shadow)]" : "border-[var(--line)]"}`}>
              {plan.recommended && <p className="absolute right-4 top-4 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent-strong)] dark:text-[var(--accent)]">Most Popular</p>}
              <p className="max-w-[9rem] text-sm font-semibold text-[var(--muted)]">{plan.name}</p>
              <p className="mt-5 text-3xl font-semibold tracking-tight">{plan.priceLabel}</p>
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
      </div>
      <p className="mt-6 text-sm leading-6 text-[var(--muted)]">
        Capacity is the combined current follower count of your actively monitored profiles. Manual identity-level refreshes are available at least 24 hours apart.
      </p>
      <div className="mt-5 text-center text-sm leading-6 text-[var(--muted)]"><span>Already purchased?</span> <RestoreAccess /></div>
    </section>
  );
}
