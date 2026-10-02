import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  Check,
  DownloadSimple,
  FileCsv,
  LockSimple,
  MagnifyingGlass,
  UserMinus,
  UsersThree,
} from "@phosphor-icons/react/dist/ssr";

import { TrackingPricingSection } from "@/components/tracking-pricing-section";
import { SiteFooter } from "@/components/site-footer";
import { SiteLogo } from "@/components/site-logo";
import { UnfollowerTracker } from "@/components/unfollower-tracker";
import { serializeJsonLd } from "@/lib/structured-data";
import {
  unfollowerTrackerFaqItems,
  unfollowerTrackerMeta,
  unfollowerTrackerStructuredData,
} from "@/lib/unfollower-tracker/faq";

export const metadata: Metadata = {
  title: unfollowerTrackerMeta.title,
  description: unfollowerTrackerMeta.description,
  alternates: { canonical: unfollowerTrackerMeta.url },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    url: unfollowerTrackerMeta.url,
    title: unfollowerTrackerMeta.title,
    description: unfollowerTrackerMeta.description,
  },
};

const steps = [
  ["Enter a public Instagram username", "Start with a supported public profile.", MagnifyingGlass],
  ["Create your first follower snapshot", "The complete baseline becomes the starting point for future comparisons.", CalendarCheck],
  ["Check again later", "Compare complete snapshots to see which stable account identities are no longer following.", UserMinus],
] as const;

const features = [
  ["Unfollower List", "Compare complete follower snapshots to identify accounts that disappeared from the list.", UserMinus],
  ["Weekly Checks", "Compare snapshots over time without promising real-time monitoring.", CalendarCheck],
  ["CSV Export", "Export available unfollower results to CSV.", DownloadSimple],
  ["No Instagram Login", "No Instagram password or account connection is required for supported public profiles.", LockSimple],
] as const;

const comparison = [
  ["Instagram login required", "No", "No", "No"],
  ["ZIP upload required", "No", "Yes", "No"],
  ["Historical baseline", "Created by the tool", "Depends on saved ZIPs", "Count snapshots"],
  ["Identity-level comparison", "Yes, with complete snapshots", "Manual", "No"],
  ["CSV", "Real unfollower results", "Manual processing", "Count history"],
  ["Public-profile support", "Yes", "Your own archive", "Yes"],
] as const;

export default function UnfollowerTrackerPage() {
  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(unfollowerTrackerStructuredData) }} />
      <header className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <SiteLogo />
        <nav aria-label="Site navigation" className="hidden items-center gap-5 text-sm font-medium text-[var(--muted)] sm:flex">
          <Link href="/follower-tracker" className="focus-ring hover:text-[var(--text)]">Follower Tracker</Link>
          <Link href="/unfollower-tracker" aria-current="page" className="focus-ring text-[var(--text)]">Unfollower Tracker</Link>
          <Link href="/following-viewer" className="focus-ring hover:text-[var(--text)]">Following Viewer</Link>
          <Link href="/pricing" className="focus-ring hover:text-[var(--text)]">Pricing</Link>
        </nav>
      </header>

      <section className="mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6 md:pb-24 md:pt-16 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">Complete snapshot comparison</p>
          <h1 className="mt-4 text-4xl font-semibold leading-[1.04] tracking-[-0.045em] sm:text-6xl">Instagram Unfollower Tracker</h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-[var(--muted)] sm:text-lg">Track public Instagram profiles over time and compare follower snapshots to see who stopped following.</p>
          <p className="mt-3 text-sm font-medium text-[var(--muted)]">No Instagram login · No password · Nothing to install</p>
          <div id="unfollower-tool" className="mx-auto mt-8 max-w-2xl"><UnfollowerTracker /></div>
        </div>
      </section>

      <section aria-labelledby="how-heading" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <h2 id="how-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">How it works</h2>
        <ol className="mt-10 grid overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] md:grid-cols-3">{steps.map(([title, body, Icon], index) => <li key={title} className={`p-7 ${index ? "border-t border-[var(--line)] md:border-l md:border-t-0" : ""}`}><Icon aria-hidden size={28} weight="duotone" className="text-[var(--accent)]" /><p className="mt-6 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Step {index + 1}</p><h3 className="mt-2 text-xl font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{body}</p></li>)}</ol>
      </section>

      <section aria-labelledby="features-heading" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <h2 id="features-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Built for trustworthy snapshot comparison</h2>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{features.map(([title, body, Icon]) => <article key={title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6"><Icon aria-hidden size={28} weight="duotone" className="text-[var(--accent)]" /><h3 className="mt-5 text-lg font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{body}</p></article>)}</div>
      </section>

      <section aria-labelledby="who-heading" className="bg-[var(--surface-strong)]">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:px-8 lg:py-24">
          <div><h2 id="who-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Who unfollowed me on Instagram?</h2><div className="mt-6 space-y-4 leading-7 text-[var(--muted)]"><p>Instagram does not provide a complete historical unfollower list. To identify an unfollower, the tool needs a complete follower list from two different points in time.</p><p>An account present in Monday&apos;s complete snapshot but missing from Friday&apos;s complete snapshot can be reported as no longer present. The first snapshot is only the baseline, so tracking cannot reach back before it was created.</p><p>Follower-count change alone is not enough: an account can gain 100 followers and lose 50 at the same time. Identity-level comparison still finds those 50 unfollows even though the total count increased.</p></div></div>
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7"><p className="text-sm font-semibold text-[var(--muted)]">Complete snapshot A</p><div className="mt-4 space-y-2">{["alice", "bob", "john", "mike"].map((name) => <p key={name} className="rounded-lg bg-[var(--surface-strong)] px-4 py-2 text-sm">@{name}</p>)}</div><ArrowRight aria-hidden className="my-5 text-[var(--accent)]" /><p className="text-sm font-semibold text-[var(--muted)]">Complete snapshot B</p><div className="mt-4 space-y-2">{["alice", "john", "mike", "lucy"].map((name) => <p key={name} className="rounded-lg bg-[var(--surface-strong)] px-4 py-2 text-sm">@{name}</p>)}</div><p className="mt-5 font-semibold text-[var(--accent)]">Unfollower: @bob · New follower: @lucy</p></div>
        </div>
      </section>

      <section aria-labelledby="uses-heading" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 id="uses-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Useful for recurring audience research</h2><div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{["Creator growth tracking", "Competitor audience shifts", "Agency client reporting", "Audience cleanup and follower-list research"].map((title) => <article key={title} className="rounded-2xl border border-[var(--line)] p-6"><UsersThree aria-hidden className="text-[var(--accent)]" size={27} weight="duotone" /><h3 className="mt-5 font-semibold">{title}</h3></article>)}</div></section>

      <section aria-labelledby="tracker-difference" className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 id="tracker-difference" className="text-3xl font-semibold tracking-tight sm:text-4xl">Unfollower Tracker vs Follower Tracker</h2><div className="mt-10 grid gap-5 md:grid-cols-2"><article className="rounded-2xl border border-[var(--accent)] bg-[var(--surface)] p-7"><UserMinus aria-hidden size={30} className="text-[var(--accent)]" /><h3 className="mt-5 text-xl font-semibold">Unfollower Tracker</h3><p className="mt-3 leading-7 text-[var(--muted)]">Answers which stable account identities disappeared from two complete follower-list snapshots.</p></article><Link href="/follower-tracker" className="focus-ring rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7 transition hover:border-[var(--accent)]"><CalendarCheck aria-hidden size={30} className="text-[var(--accent)]" /><h3 className="mt-5 text-xl font-semibold">Follower Tracker</h3><p className="mt-3 leading-7 text-[var(--muted)]">Answers how many followers a public profile gained or lost using count snapshots, history and trends.</p><span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[var(--accent)]">Open Follower Tracker <ArrowRight aria-hidden /></span></Link></div></section>

      <section aria-labelledby="comparison-heading" className="bg-[var(--surface-strong)]"><div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 id="comparison-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">A direct alternative to manual ZIP comparison</h2><div className="mt-10 overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)]"><table className="w-full min-w-[760px] text-left text-sm"><thead><tr className="border-b border-[var(--line)]"><th className="p-4">Feature</th><th className="p-4 text-[var(--accent)]">This tool</th><th className="p-4">Instagram ZIP/manual</th><th className="p-4">Follower-count tracker</th></tr></thead><tbody>{comparison.map((row) => <tr key={row[0]} className="border-b border-[var(--line)] last:border-0">{row.map((cell, index) => <td key={cell} className={`p-4 ${index === 0 ? "font-semibold" : "text-[var(--muted)]"}`}>{cell}</td>)}</tr>)}</tbody></table></div></div></section>

      <TrackingPricingSection freeHref="/follower-tracker#follower-tracker-handle" heading="Tracking plans for unfollower comparison" />

      <section aria-labelledby="why-heading" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 id="why-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Why choose us</h2><div className="mt-10 grid gap-8 sm:grid-cols-2">{[["No Instagram App Login", "Public profiles work without an Instagram password or account connection."], ["Public Data Only", "Private follower lists are not accessed or inferred."], ["Built for Snapshot Comparison", "Only two complete identity snapshots can produce an unfollower result."], ["CSV-Friendly Results", "Download real available diff results in a spreadsheet-safe format."]].map(([title, body]) => <div key={title}><Check aria-hidden weight="bold" className="text-[var(--accent)]" /><h3 className="mt-4 text-xl font-semibold">{title}</h3><p className="mt-2 leading-7 text-[var(--muted)]">{body}</p></div>)}</div><div className="mt-10 flex flex-wrap gap-5 text-sm font-semibold"><Link href="/" className="text-[var(--accent)]">IG follower export tool</Link><Link href="/follower-tracker" className="text-[var(--accent)]">Follower Tracker</Link><Link href="/following-viewer" className="text-[var(--accent)]">Following Viewer</Link><Link href="/pricing" className="text-[var(--accent)]">Pricing</Link></div></section>

      <section id="faq" aria-labelledby="faq-heading" className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 id="faq-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Instagram unfollower tracker FAQ</h2><div className="mt-8 space-y-3">{unfollowerTrackerFaqItems.map((item) => <details key={item.question} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6"><summary className="focus-ring cursor-pointer list-none font-semibold">{item.question}</summary><p className="mt-3 leading-7 text-[var(--muted)]">{item.answer}</p></details>)}</div></section>

      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><div className="rounded-2xl bg-[var(--accent-soft)] px-6 py-14 text-center sm:px-10 sm:py-20"><FileCsv aria-hidden size={34} className="mx-auto text-[var(--accent)]" /><h2 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">Create your first follower baseline.</h2><p className="mx-auto mt-4 max-w-xl leading-7 text-[var(--muted)]">Start with a public profile today, then check again later to compare complete snapshots.</p><a href="#unfollower-tool" className="focus-ring mt-7 inline-flex rounded-full bg-[var(--accent)] px-7 py-3.5 font-semibold text-white dark:text-[#101512]">Track Unfollowers</a></div></section>
      <SiteFooter />
    </main>
  );
}
