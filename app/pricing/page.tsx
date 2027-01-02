import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { CaretDown } from "@phosphor-icons/react/dist/ssr";

import { PricingSection } from "@/components/pricing-section";
import { ProMembershipPricing } from "@/components/pro-membership-pricing";
import exportMotion from "@/components/export-motion.module.css";
import { RestoreAccess } from "@/components/restore-access";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { TrackingPricingSection } from "@/components/tracking-pricing-section";
import { getPricingFaqItems, getPricingFaqStructuredData } from "@/lib/pricing-faq";
import { BUNDLE_ANNUAL_PLAN, BUNDLE_PRO_PLAN, paidPlans } from "@/lib/pricing";
import { siteUrl } from "@/lib/site";
import { isAnnualMembershipEnabled, isBundleCheckoutEnabled } from "@/lib/waffo/config";
import { weeklyTrackingConfigured } from "@/lib/unfollower-tracker/weekly-config";

import { getFreeExportEnabled } from "@/lib/free-export";
import { getFreeTrackingEnabled } from "@/lib/free-tracking";

const url = new URL("/pricing", siteUrl).href;

function getRegionalPaymentNote(requestHeaders: Pick<Headers, "get">) {
  const country = requestHeaders.get("cf-ipcountry");
  switch (country?.trim().toUpperCase()) {
    case "BR":
      return {
        lang: "pt-BR",
        text: "Ao comprar um pacote avulso de exportação, confira no checkout da Waffo se Pix, boleto ou PicPay estão disponíveis para o seu pedido.",
      };
    case "MX":
    case "CL":
      return {
        lang: "es-419",
        text: "Si compras un paquete de exportación de pago único, consulta en la página de pago de Waffo si Mercado Pago está disponible para tu pedido.",
      };
    default:
      return null;
  }
}

export const metadata: Metadata = {
  title: "Pricing — Export Packs & Unfollower Tracking",
  description: "Export Instagram followers to CSV or track supported public profiles over time. Choose an export pack or start follower tracking.",
  alternates: { canonical: url },
  robots: { index: true, follow: true },
  openGraph: {
    title: "Pricing — Export Packs & Unfollower Tracking",
    description: "Export Instagram followers to CSV or track supported public profiles over time. Choose an export pack or start follower tracking.",
    url,
    type: "website",
  },
};

export default async function PricingPage() {
  const [exportEnabled, trackingEnabled, requestHeaders] = await Promise.all([
    getFreeExportEnabled(),
    getFreeTrackingEnabled(),
    headers(),
  ]);
  const regionalPaymentNote = getRegionalPaymentNote(requestHeaders);
  const weeklyEnabled = weeklyTrackingConfigured();
  const bundleEnabled = isBundleCheckoutEnabled();
  const annualEnabled = bundleEnabled && isAnnualMembershipEnabled();
  const pricingFaqItems = getPricingFaqItems(exportEnabled, trackingEnabled, weeklyEnabled, bundleEnabled);
  const pricingFaqStructuredData = getPricingFaqStructuredData(exportEnabled, trackingEnabled, weeklyEnabled, bundleEnabled);
  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(pricingFaqStructuredData) }} />
      <SiteHeader />

      <section className={`${exportMotion.hero} px-5 text-center sm:px-6 ${bundleEnabled ? "pt-6 sm:pt-9" : "pb-14 pt-12 sm:pb-16 sm:pt-16 lg:pt-20"}`}>
        {!bundleEnabled && <p className="text-sm font-semibold text-[var(--accent)]">Export or monitor</p>}
        <h1 className={`${exportMotion.pageTitle} ${bundleEnabled ? "text-3xl sm:text-4xl" : "mt-4 text-4xl sm:text-5xl lg:text-6xl"}`}>Pricing</h1>
        {bundleEnabled ? (
          <>
            <p className="mx-auto mt-2 max-w-2xl text-base leading-6 text-[var(--muted)] sm:text-lg">
              Pro Membership{" "}
              <strong className="whitespace-nowrap font-semibold text-[var(--text)]">
                {paidPlans[annualEnabled ? BUNDLE_ANNUAL_PLAN : BUNDLE_PRO_PLAN].priceLabel}
              </strong>
              {annualEnabled && <> or <span className="whitespace-nowrap">{paidPlans[BUNDLE_PRO_PLAN].priceLabel}</span></>}
            </p>
            <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
              One-time export packs from {paidPlans.starter.priceLabel}.
            </p>
          </>
        ) : (
          <>
            <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-[var(--muted)] sm:text-lg sm:leading-8">
              Two ways to work with public Instagram data: export a follower list once, or track supported profiles over time. {exportEnabled ? "Start free and upgrade when you need more." : "Choose the plan that fits your research."}
            </p>
            <div className="mx-auto mt-8 grid max-w-3xl gap-4 text-left sm:grid-cols-2">
              <a href="#export-pricing" className="focus-ring rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 transition hover:border-[var(--accent)]"><span className="text-sm font-semibold text-[var(--accent)]">Need a list once?</span><strong className="mt-2 block text-xl">Choose Export</strong></a>
              <a href="#tracking-pricing" className="focus-ring rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 transition hover:border-[var(--accent)]"><span className="text-sm font-semibold text-[var(--accent)]">Need to watch it change?</span><strong className="mt-2 block text-xl">Choose Tracking</strong></a>
            </div>
          </>
        )}
      </section>

      {bundleEnabled && <div id="tracking-pricing" />}
      <div id="export-pricing">
        <PricingSection
          showAllPlansLink={false}
          freeHref="/#instagram-handle"
          includeFreeTracking={bundleEnabled && trackingEnabled}
          membershipOffer={bundleEnabled ? <ProMembershipPricing annualAvailable={annualEnabled} /> : undefined}
          oneTimePaymentNote={regionalPaymentNote && (
            <p lang={regionalPaymentNote.lang} className="max-w-3xl text-sm leading-6 text-[var(--muted)]">
              {regionalPaymentNote.text}
            </p>
          )}
        />
      </div>
      {!bundleEnabled && <TrackingPricingSection freeEnabled={trackingEnabled} />}

      {!bundleEnabled && <section aria-labelledby="compare-products" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <h2 id="compare-products" className="text-3xl font-semibold tracking-tight sm:text-4xl">Export vs Tracking</h2>
        <div className="mt-8 overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
          <table className="w-full min-w-[42rem] text-left text-sm">
            <thead><tr className="border-b border-[var(--line)]"><th className="p-4">Feature</th><th className="p-4">Export</th><th className="p-4">Tracking</th></tr></thead>
            <tbody className="text-[var(--muted)]">
              {[
                ["Use case", "One-time follower-list research", "Monitor supported profiles over time"],
                ["Entitlement unit", "Export Credits (1 Credit per 10 rows)", "Tracking Credits (1 Credit per 10 monitored followers)"],
                ["Purchase type", exportEnabled ? "Free, one-time packs, or monthly" : "One-time packs or monthly", trackingEnabled ? "Free count history or paid subscription" : "Paid subscription"],
                ["Identity-level list", "Follower list", "Paid identity comparison"],
                ["CSV", "Follower CSV", "Paid unfollower-result CSV"],
                ["Historical monitoring", "No", "Yes"],
              ].map(([feature, exportValue, trackingValue]) => <tr key={feature} className="border-b border-[var(--line)] last:border-0"><th className="p-4 font-medium text-[var(--text)]">{feature}</th><td className="p-4">{exportValue}</td><td className="p-4">{trackingValue}</td></tr>)}
            </tbody>
          </table>
        </div>
      </section>}

      <section aria-labelledby="capacity-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20"><h2 id="capacity-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">How capacity works</h2><div className="mt-10 grid gap-5 sm:grid-cols-2"><article className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"><h3 className="text-lg font-semibold">Export uses Export Credits</h3><p className="mt-3 text-sm leading-6 text-[var(--muted)]">A new follower-list export uses Export Credits only for rows successfully delivered (1 Credit per 10 rows). Completed CSV files can be downloaded again during their availability window without using more Credits.</p></article><article className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"><h3 className="text-lg font-semibold">Tracking uses Tracking Credits</h3><p className="mt-3 text-sm leading-6 text-[var(--muted)]">Tracking Credits are occupied by the combined current follower counts of your active tracked profiles (1 Credit per 10 followers) and released when you stop tracking a profile. Tracking the same profile in both tracker tools never occupies capacity twice.</p></article></div></section>

      <section id="faq" aria-labelledby="pricing-faq" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20"><div className="mx-auto max-w-4xl"><h2 id="pricing-faq" className="text-3xl font-semibold tracking-tight sm:text-4xl">Pricing FAQ</h2><div className="mt-8 space-y-3">{pricingFaqItems.map((item) => <details key={item.question} className="group rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6"><summary className="focus-ring flex cursor-pointer list-none items-start justify-between gap-4 font-semibold marker:hidden"><span>{item.question}</span><CaretDown aria-hidden size={18} weight="bold" className="mt-0.5 shrink-0 text-[var(--muted)] transition-transform duration-200 group-open:rotate-180" /></summary><p className="mt-3 leading-7 text-[var(--muted)]">{item.answer}</p></details>)}</div></div></section>

      <section className="mx-auto max-w-[1200px] px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8 lg:pb-20"><div className="mx-auto max-w-4xl rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-8 text-center sm:p-12"><h2 className="text-3xl font-semibold tracking-tight">{bundleEnabled ? "Start with the tools you need" : "Start with the product that fits the job"}</h2><p className="mx-auto mt-4 max-w-2xl leading-7 text-[var(--muted)]">Use Export when you need a list. Use Tracking when you need to understand change over time.</p><div className="mt-7 flex flex-wrap justify-center gap-3"><Link href="/#instagram-handle" className="focus-ring inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl bg-[var(--accent)] px-6 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]">Start an export</Link><Link href="/follower-tracker#follower-tracker-handle" className="focus-ring inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl border border-[var(--line)] px-6 font-semibold transition hover:border-[var(--accent)]">{trackingEnabled ? "Start free tracking" : "Open Follower Tracker"}</Link></div><p className="mt-6 text-sm text-[var(--muted)]">Secure checkout through Waffo · Already purchased? <RestoreAccess /></p></div></section>
      <SiteFooter />
    </main>
  );
}
