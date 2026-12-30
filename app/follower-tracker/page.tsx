import type { Metadata } from "next";
import Link from "next/link";
import { RelatedReading } from "@/components/related-reading";
import exportMotion from "@/components/export-motion.module.css";

import {
  ChartLineUp,
  CaretDown,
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
import { isBundleCheckoutEnabled } from "@/lib/waffo/config";
import { TrackingPricingSection } from "@/components/tracking-pricing-section";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import {
  getFollowerTrackerFaqItems,
  getFollowerTrackerStructuredData,
  followerTrackerPageMeta,
  getFollowerTrackerDescription,
} from "@/lib/follower-tracker/faq";
import { getFreeTrackingEnabled } from "@/lib/free-tracking";
import { serializeJsonLd } from "@/lib/structured-data";

export async function generateMetadata() {
  const freeTrackingEnabled = await getFreeTrackingEnabled();
  const description = getFollowerTrackerDescription(freeTrackingEnabled);
  return {
    title: followerTrackerPageMeta.title,
    description,
    alternates: { canonical: followerTrackerPageMeta.url },
    robots: { index: true, follow: true },
    openGraph: {
      type: "website",
      url: followerTrackerPageMeta.url,
      title: followerTrackerPageMeta.title,
      description,
    },
    twitter: {
      card: "summary_large_image",
      title: followerTrackerPageMeta.title,
      description,
      images: ["/audience-export-visual.png"],
    },
  } satisfies Metadata;
}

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

export default async function FollowerTrackerPage() {
  const freeTrackingEnabled = await getFreeTrackingEnabled();
  const faqItems = getFollowerTrackerFaqItems(freeTrackingEnabled);
  const structuredData = getFollowerTrackerStructuredData(freeTrackingEnabled);

  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />

      <SiteHeader />

      <section className={`${exportMotion.hero} px-5 pb-14 pt-12 sm:px-6 sm:pb-16 sm:pt-16 lg:pb-20`}>
        <div className="mx-auto max-w-2xl text-center">
          <h1 className={`${exportMotion.pageTitle} text-4xl sm:text-5xl lg:text-6xl`}>
            Instagram Follower Tracker
          </h1>
          <p className="mt-5 text-base leading-7 text-[var(--muted)] sm:text-lg">
            Watch any public account&apos;s follower count move over time. No app, no login, no password.
          </p>
          <div className="mx-auto mt-7 flex justify-center">
            <FollowerTracker bundleEnabled={isBundleCheckoutEnabled()} />
          </div>
        </div>
      </section>

      <section aria-labelledby="how-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="max-w-2xl">
          <h2 id="how-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">How it works</h2>
        </div>
        <ol className="mt-10 grid gap-4 md:grid-cols-3 md:gap-5">
          {steps.map((step, index) => {
            const Icon = step.icon;
            return (
              <li key={step.title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
                <div className="flex items-center justify-between gap-4">
                  <span className="grid size-10 place-items-center rounded-full bg-[var(--accent-soft)] text-sm font-semibold tabular-nums text-[var(--accent)]">
                    {`0${index + 1}`}
                  </span>
                  <Icon aria-hidden size={24} weight="duotone" className="text-[var(--accent)]" />
                </div>
                <h3 className="mt-5 text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{step.body}</p>
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="features-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="max-w-2xl">
          <h2 id="features-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Built for follower-count tracking</h2>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 md:gap-5 lg:grid-cols-4">
          {features.map((feature) => {
            const Icon = feature.icon;
            return (
              <article key={feature.title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
                <Icon aria-hidden size={26} weight="duotone" className="text-[var(--accent)]" />
                <h3 className="mt-5 text-lg font-semibold">{feature.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{feature.body}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="comparison-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="max-w-2xl">
          <h2 id="comparison-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Browser-based tracking without Instagram login
          </h2>
        </div>
        <div className="mt-10 overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full min-w-[42rem] text-left text-sm">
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

      <TrackingPricingSection freeHref="#follower-tracker-handle" heading="Choose a Tracking plan" freeEnabled={freeTrackingEnabled} />

      <section aria-labelledby="why-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="max-w-2xl">
          <h2 id="why-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Why choose us</h2>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 md:gap-5">
          {whyChoose.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
                <Icon aria-hidden size={26} weight="duotone" className="text-[var(--accent)]" />
                <h3 className="mt-5 text-lg font-semibold">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{item.body}</p>
              </div>
            );
          })}
        </div>
        <p className="mt-8 text-sm leading-6">
          <Link href="/" className="font-semibold text-[var(--accent)] underline-offset-4 hover:underline">ig follower export tool</Link>
        </p>
      </section>

      <section id="faq" aria-labelledby="faq-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="max-w-4xl">
          <h2 id="faq-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Instagram follower tracker FAQ</h2>
          <div className="mt-8 space-y-3">
            {faqItems.map((faq) => (
              <details key={faq.question} className="group rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
                <summary className="focus-ring flex cursor-pointer list-none items-start justify-between gap-4 marker:hidden">
                  <h2 className="text-base font-semibold leading-6 sm:text-lg">{faq.question}</h2>
                  <CaretDown aria-hidden size={18} weight="bold" className="mt-0.5 shrink-0 text-[var(--muted)] transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <p className="mt-3 max-w-3xl whitespace-pre-line leading-7 text-[var(--muted)]">{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="unfollowers-heading" className="mx-auto max-w-[1200px] px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8 lg:pb-20">
        <div className="mx-auto max-w-4xl rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-6 py-10 text-center sm:px-10">
          <h2 id="unfollowers-heading" className="text-2xl font-semibold tracking-tight">Unfollower Tracker</h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-[var(--muted)]">
            The{" "}<Link href="/unfollower-tracker" className="focus-ring font-semibold text-[var(--accent-strong)] underline underline-offset-4">Instagram unfollower tracker</Link>{" "}
            compares complete follower-list snapshots to identify which stable account identities disappeared between checks.
          </p>
          <Link href="/unfollower-tracker" className="focus-ring mt-5 inline-flex rounded-xl border border-[var(--line)] px-5 py-2.5 text-sm font-semibold text-[var(--accent)]">Open Unfollower Tracker</Link>
        </div>
      </section>

      <RelatedReading page="/follower-tracker" />
      <section aria-labelledby="related-tools-heading" className="mx-auto max-w-[1200px] px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8 lg:pb-20">
        <div className="mx-auto max-w-4xl">
          <h2 id="related-tools-heading" className="text-2xl font-semibold tracking-tight">Related tools</h2>
          <div className="mt-5 flex flex-wrap gap-5 text-sm font-semibold">
            <Link href="/unfollower-tracker" className="focus-ring text-[var(--accent)]">Unfollower Tracker</Link>
            <Link href="/following-viewer" className="focus-ring text-[var(--accent)]">Following Viewer</Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="cta-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-6 py-14 text-center sm:px-10 sm:py-16">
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
