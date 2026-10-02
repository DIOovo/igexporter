import type { Metadata } from "next";
import Link from "next/link";

import { PricingSection } from "@/components/pricing-section";
import { RestoreAccess } from "@/components/restore-access";
import { SiteFooter } from "@/components/site-footer";
import { SiteLogo } from "@/components/site-logo";
import { TrackingPricingSection } from "@/components/tracking-pricing-section";
import { pricingFaqItems, pricingFaqStructuredData } from "@/lib/pricing-faq";
import { siteUrl } from "@/lib/site";

const url = new URL("/pricing", siteUrl).href;

export const metadata: Metadata = {
  title: "Pricing — Export Packs & Unfollower Tracking",
  description: "Export Instagram followers to CSV or track supported public profiles over time. Start free, choose an export pack, or upgrade to follower tracking.",
  alternates: { canonical: url },
  robots: { index: true, follow: true },
  openGraph: {
    title: "Pricing — Export Packs & Unfollower Tracking",
    description: "Export Instagram followers to CSV or track supported public profiles over time. Start free, choose an export pack, or upgrade to follower tracking.",
    url,
    type: "website",
  },
};

export default function PricingPage() {
  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(pricingFaqStructuredData) }} />
      <header className="mx-auto flex max-w-7xl items-center justify-between px-4 py-5 sm:px-6 lg:px-8">
        <SiteLogo />
        <nav aria-label="Site navigation" className="flex items-center gap-4 text-sm font-medium text-[var(--muted)]">
          <Link href="/" className="focus-ring hover:text-[var(--text)]">Export</Link>
          <Link href="/follower-tracker" className="focus-ring hover:text-[var(--text)]">Follower Tracker</Link>
          <Link href="/unfollower-tracker" className="focus-ring hover:text-[var(--text)]">Unfollower Tracker</Link>
        </nav>
      </header>

      <section className="mx-auto max-w-5xl px-4 pb-12 pt-16 text-center sm:px-6 lg:px-8 lg:pt-24">
        <p className="text-sm font-semibold text-[var(--accent)]">Export or monitor</p>
        <h1 className="mt-4 text-5xl font-semibold tracking-[-0.04em] sm:text-6xl">Pricing</h1>
        <p className="mx-auto mt-6 max-w-3xl text-lg leading-8 text-[var(--muted)]">
          Two ways to work with public Instagram data: export a follower list once, or track supported profiles over time. Start free and upgrade when you need more.
        </p>
        <div className="mx-auto mt-10 grid max-w-3xl gap-4 text-left sm:grid-cols-2">
          <a href="#export-pricing" className="focus-ring rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 transition hover:border-[var(--accent)]"><span className="text-sm font-semibold text-[var(--accent)]">Need a list once?</span><strong className="mt-2 block text-xl">Choose Export</strong></a>
          <a href="#tracking-pricing" className="focus-ring rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 transition hover:border-[var(--accent)]"><span className="text-sm font-semibold text-[var(--accent)]">Need to watch it change?</span><strong className="mt-2 block text-xl">Choose Tracking</strong></a>
        </div>
      </section>

      <div id="export-pricing"><PricingSection showAllPlansLink={false} /></div>
      <TrackingPricingSection />

      <section aria-labelledby="compare-products" className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <h2 id="compare-products" className="text-3xl font-semibold tracking-tight sm:text-4xl">Export vs Tracking</h2>
        <div className="mt-8 overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full min-w-[42rem] text-left text-sm">
            <thead><tr className="border-b border-[var(--line)]"><th className="p-4">Feature</th><th className="p-4">Export</th><th className="p-4">Tracking</th></tr></thead>
            <tbody className="text-[var(--muted)]">
              {[
                ["Use case", "One-time follower-list research", "Monitor supported profiles over time"],
                ["Entitlement unit", "Follower rows", "Active monitored followers"],
                ["Purchase type", "Free, one-time packs, or monthly", "Free count history or paid subscription"],
                ["Identity-level list", "Follower list", "Paid identity comparison"],
                ["CSV", "Follower CSV", "Paid unfollower-result CSV"],
                ["Historical monitoring", "No", "Yes"],
              ].map(([feature, exportValue, trackingValue]) => <tr key={feature} className="border-b border-[var(--line)] last:border-0"><th className="p-4 font-medium text-[var(--text)]">{feature}</th><td className="p-4">{exportValue}</td><td className="p-4">{trackingValue}</td></tr>)}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-[var(--surface-strong)]"><div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 className="text-3xl font-semibold tracking-tight">How capacity works</h2><div className="mt-6 grid gap-5 sm:grid-cols-2"><article className="rounded-2xl bg-[var(--surface)] p-6"><h3 className="text-xl font-semibold">Export uses follower rows</h3><p className="mt-3 leading-7 text-[var(--muted)]">A new follower-list export deducts the rows successfully delivered. Completed CSV files can be downloaded again during their availability window without another row deduction.</p></article><article className="rounded-2xl bg-[var(--surface)] p-6"><h3 className="text-xl font-semibold">Tracking uses monitored followers</h3><p className="mt-3 leading-7 text-[var(--muted)]">The current follower counts of active tracked profiles are added together. Rechecking the same active profile does not reserve that capacity again.</p></article></div></div></section>

      <section id="faq" aria-labelledby="pricing-faq" className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 id="pricing-faq" className="text-3xl font-semibold tracking-tight">Pricing FAQ</h2><div className="mt-8 space-y-3">{pricingFaqItems.map((item) => <details key={item.question} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5"><summary className="focus-ring cursor-pointer list-none font-semibold">{item.question}</summary><p className="mt-3 leading-7 text-[var(--muted)]">{item.answer}</p></details>)}</div></section>

      <section className="mx-auto max-w-4xl px-4 pb-20 text-center sm:px-6 lg:px-8"><div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-8 sm:p-12"><h2 className="text-3xl font-semibold">Start with the product that fits the job</h2><p className="mx-auto mt-4 max-w-2xl leading-7 text-[var(--muted)]">Use Export when you need a list. Use Tracking when you need to understand change over time.</p><div className="mt-7 flex flex-wrap justify-center gap-3"><Link href="/#instagram-handle" className="focus-ring rounded-full bg-[var(--accent)] px-6 py-3 font-semibold text-white dark:text-[#101512]">Start an export</Link><Link href="/follower-tracker#follower-tracker-handle" className="focus-ring rounded-full border border-[var(--line)] px-6 py-3 font-semibold">Start free tracking</Link></div><p className="mt-6 text-sm text-[var(--muted)]">Secure checkout through Waffo · Already purchased? <RestoreAccess /></p></div></section>
      <SiteFooter />
    </main>
  );
}
