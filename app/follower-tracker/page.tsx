import type { Metadata } from "next";
import Link from "next/link";

import {
  ChartLineUp,
  DownloadSimple,
  LockSimple,
  MagnifyingGlass,
  CalendarCheck,
  ShieldCheck,
  TrendUp,
  Users,
} from "@phosphor-icons/react/dist/ssr";

import { FollowerTracker } from "@/components/follower-tracker";
import { FollowerTrackerCta } from "@/components/follower-tracker-cta";
import { FollowerTrackerProPlan } from "@/components/follower-tracker-pro-plan";
import { RestoreAccess } from "@/components/restore-access";
import { SiteFooter } from "@/components/site-footer";
import { SiteLogo } from "@/components/site-logo";
import {
  followerTrackerFaqItems,
  followerTrackerPageMeta,
  followerTrackerStructuredData,
} from "@/lib/follower-tracker/faq";
import { paidPlans } from "@/lib/pricing";
import { serializeJsonLd } from "@/lib/structured-data";

export const metadata: Metadata = {
  title: followerTrackerPageMeta.title,
  description: followerTrackerPageMeta.description,
  alternates: {
    canonical: followerTrackerPageMeta.url,
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    type: "website",
    url: followerTrackerPageMeta.url,
    title: followerTrackerPageMeta.title,
    description: followerTrackerPageMeta.description,
  },
};

const steps = [
  { title: "Enter a username", body: "Any public Instagram account.", icon: MagnifyingGlass },
  { title: "We record a snapshot", body: "We capture the account's public follower count and add it to your timeline.", icon: CalendarCheck },
  { title: "Check back anytime", body: "See how the account's follower count has changed over time.", icon: ChartLineUp },
] as const;

const features = [
  { title: "Follower Growth History", body: "Follower counts recorded over time, so you can see the real shape of an account's growth instead of a single number.", icon: ChartLineUp },
  { title: "Drops & Spikes", body: "Quickly spot when an account gained or lost followers between snapshots.", icon: TrendUp },
  { title: "Track Multiple Accounts", body: "Pro users can monitor multiple public accounts from one tracker.", icon: Users },
  { title: "Export Snapshot History", body: "Download date, follower count, following count and post count as CSV.", icon: DownloadSimple },
] as const;

const comparisonRows = [
  { feature: "Install", typical: "App often required", tracker: "Nothing — runs in your browser" },
  { feature: "Instagram login", typical: "Sometimes requested", tracker: "Never" },
  { feature: "Public account tracking", typical: "Yes", tracker: "Yes" },
  { feature: "Historical follower counts", typical: "Varies", tracker: "Yes" },
  { feature: "CSV snapshot export", typical: "Varies", tracker: "Yes" },
  { feature: "Multiple tracked accounts", typical: "Often paid", tracker: "Included with Pro" },
] as const;

const whyChoose = [
  { title: "No App, Ever", body: "Nothing to download. Use the tracker directly in your browser.", icon: ShieldCheck },
  { title: "Public Data Only", body: "The tracker reads publicly available profile information. We never ask for an Instagram password.", icon: LockSimple },
  { title: "Historical Tracking", body: "Build a follower-count timeline by checking the same public account over time.", icon: ChartLineUp },
  { title: "Export Your History", body: "Download your follower-count snapshots as CSV whenever you need them.", icon: DownloadSimple },
] as const;

export default function FollowerTrackerPage() {
  const pro = paidPlans.subscription;

  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(followerTrackerStructuredData) }}
      />

      <header className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <SiteLogo />
        <nav aria-label="Site navigation" className="flex items-center gap-5 text-sm font-medium text-[var(--muted)]">
          <Link href="/" className="focus-ring transition hover:text-[var(--text)]">
            Export Instagram Followers to CSV
          </Link>
        </nav>
      </header>

      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 md:py-16 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-4xl font-semibold leading-[1.05] tracking-[-0.045em] sm:text-5xl">
            Instagram Follower Tracker
          </h1>
          <p className="mt-5 text-base leading-7 text-[var(--muted)] sm:text-lg">
            Watch any public account&apos;s follower count move over time. No app, no login, no password.
          </p>
          <div className="mx-auto mt-7 flex justify-center">
            <FollowerTracker />
          </div>
        </div>
      </section>

      <section aria-labelledby="how-heading" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="max-w-2xl">
          <h2 id="how-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">How it works</h2>
        </div>
        <ol className="mt-10 grid gap-0 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] md:grid-cols-3">
          {steps.map((step, index) => {
            const Icon = step.icon;
            return (
              <li key={step.title} className={`p-6 sm:p-8 ${index > 0 ? "border-t border-[var(--line)] md:border-l md:border-t-0" : ""}`}>
                <Icon aria-hidden size={26} weight="duotone" className="text-[var(--accent)]" />
                <h3 className="mt-5 text-xl font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{step.body}</p>
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="features-heading" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="max-w-2xl">
          <h2 id="features-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Built for follower-count tracking</h2>
        </div>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((feature) => {
            const Icon = feature.icon;
            return (
              <article key={feature.title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
                <Icon aria-hidden size={28} weight="duotone" className="text-[var(--accent)]" />
                <h3 className="mt-5 text-lg font-semibold">{feature.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{feature.body}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="comparison-heading" className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="max-w-2xl">
          <h2 id="comparison-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Browser-based tracking without Instagram login
          </h2>
        </div>
        <div className="mt-10 overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--line)]">
                <th scope="col" className="px-5 py-4 font-semibold text-[var(--text)]">Feature</th>
                <th scope="col" className="px-5 py-4 font-semibold text-[var(--text)]">Typical app-based tracker</th>
                <th scope="col" className="px-5 py-4 font-semibold text-[var(--accent)]">IG Follower Tracker</th>
              </tr>
            </thead>
            <tbody>
              {comparisonRows.map((row) => (
                <tr key={row.feature} className="border-b border-[var(--line)] last:border-b-0">
                  <th scope="row" className="px-5 py-3.5 font-medium text-[var(--text)]">{row.feature}</th>
                  <td className="px-5 py-3.5 text-[var(--muted)]">{row.typical}</td>
                  <td className="px-5 py-3.5 font-medium text-[var(--text)]">{row.tracker}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="pricing" aria-labelledby="pricing-heading" className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="max-w-2xl">
          <h2 id="pricing-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Pricing</h2>
        </div>
        <div className="mt-10 grid gap-5 sm:grid-cols-2">
          <article className="flex min-h-full flex-col rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
            <p className="text-sm font-semibold text-[var(--muted)]">Free</p>
            <p className="mt-5 text-4xl font-semibold tracking-tight">$0</p>
            <div className="my-6 h-px bg-[var(--line)]" />
            <p className="flex-1 text-sm leading-6 text-[var(--muted)]">
              Track 1 public account and start a follower-count timeline. No Instagram login required.
            </p>
            <a
              href="#follower-tracker-handle"
              className="focus-ring mt-7 inline-flex w-full items-center justify-center whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 py-3 font-semibold transition hover:border-[var(--accent)] active:scale-[0.98]"
            >
              Start Tracking
            </a>
          </article>

          <article className="flex min-h-full flex-col rounded-2xl border border-[var(--accent)] bg-[var(--surface)] p-6 sm:p-7 shadow-[0_18px_60px_var(--shadow)]">
            <p className="text-sm font-semibold text-[var(--muted)]">Pro</p>
            <p className="mt-5 text-4xl font-semibold tracking-tight">{pro.priceLabel}</p>
            <div className="my-6 h-px bg-[var(--line)]" />
            <ul className="flex-1 space-y-2 text-sm leading-6 text-[var(--muted)]">
              <li>Track multiple public accounts</li>
              <li>Export snapshot history to CSV</li>
              <li className="pt-2 font-medium text-[var(--text)]">8,000 data rows/month for follower &amp; following research</li>
            </ul>
            <div className="mt-7">
              <FollowerTrackerProPlan />
            </div>
          </article>
        </div>
        <div className="mt-5 text-center text-sm leading-6 text-[var(--muted)]">
          <span>Already purchased?</span> <RestoreAccess />
        </div>
      </section>

      <section aria-labelledby="why-heading" className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="max-w-2xl">
          <h2 id="why-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Why choose us</h2>
        </div>
        <div className="mt-10 grid gap-12 sm:grid-cols-2">
          {whyChoose.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title}>
                <Icon aria-hidden size={34} weight="duotone" className="text-[var(--accent)]" />
                <h3 className="mt-5 text-2xl font-semibold tracking-tight">{item.title}</h3>
                <p className="mt-4 max-w-lg leading-7 text-[var(--muted)]">{item.body}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section id="faq" aria-labelledby="faq-heading" className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <h2 id="faq-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Instagram follower tracker FAQ</h2>
        <div className="mt-8 space-y-3">
          {followerTrackerFaqItems.map((faq) => (
            <details key={faq.question} className="group rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
              <summary className="focus-ring cursor-pointer list-none marker:hidden">
                <h2 className="pr-8 text-base font-semibold leading-6 sm:text-lg">{faq.question}</h2>
              </summary>
              <p className="mt-3 max-w-3xl leading-7 text-[var(--muted)]">{faq.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="unfollowers-heading" className="mx-auto max-w-4xl px-4 pb-16 sm:px-6 lg:px-8 lg:pb-24">
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-6 py-8 text-center sm:px-10">
          <h2 id="unfollowers-heading" className="text-2xl font-semibold tracking-tight">Unfollower Tracking — Coming Soon</h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-[var(--muted)]">
            Future versions will compare follower-list snapshots to identify accounts that appeared or disappeared between scans.
          </p>
        </div>
      </section>

      <section aria-labelledby="cta-heading" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="rounded-2xl bg-[var(--accent-soft)] px-6 py-14 text-center sm:px-10 sm:py-20">
          <h2 id="cta-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Start tracking any public account.</h2>
          <p className="mx-auto mt-4 max-w-xl leading-7 text-[var(--muted)]">
            Enter a username, record a snapshot, and watch the follower count move over time.
          </p>
          <div className="mt-8">
            <FollowerTrackerCta />
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
