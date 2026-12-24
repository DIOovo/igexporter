import {
  ArrowRight,
  CaretDown,
  Export,
  FileCsv,
  Globe,
  LockSimple,
  MagnifyingGlass,
  PuzzlePiece,
  Receipt,
  ShieldCheck,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";

import { ExportTutorialVideo } from "@/components/export-tutorial-video";
import exportMotion from "@/components/export-motion.module.css";
import { InstagramExporter } from "@/components/instagram-exporter";
import { PricingSection } from "@/components/pricing-section";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { getExportFaqItems } from "@/lib/faq";
import { getHomepageStructuredData, serializeJsonLd } from "@/lib/structured-data";
import { getFreeExportEnabled } from "@/lib/free-export";
import { getFreeTrackingEnabled } from "@/lib/free-tracking";
import { isBundleCheckoutEnabled } from "@/lib/waffo/config";

const longFormParagraphs = [
  "An IG follower export tool helps turn a public Instagram audience into a CSV that is easier to review, filter, and compare. Instead of asking for an Instagram password or account connection, this tool starts with a public profile check. You can enter a username, an @username, or an Instagram profile URL. The input is normalized before the server requests profile information, so the workflow stays simple even when the original handle format varies.",
  "The profile-first workflow is important because follower exports can require several requests. A profile check returns the target account's follower count and the public profile fields available for export. The page then shows an export estimate before any follower data is requested. These values are clearly labeled as estimates because data availability and plan limits can affect the final result. No follower page is requested until you explicitly select Start export.",
  "After confirmation, the server requests Instagram follower pages and follows the pagination returned with each response. The export stops when there is no more data, when the plan limit is reached, or when the server time budget is close. Completed and partial exports both report the follower rows collected. The resulting CSV is generated on the server and protected against common spreadsheet formula injection risks.",
  "For influencer marketing, a CSV can support audience research and campaign planning. For competitor analysis, it can provide a structured starting point for reviewing public follower information across normal spreadsheet workflows. The tool only exports fields that are present in the available public data, so optional values may be empty. Private Instagram accounts cannot be exported, and the service does not promise unlimited or complete exports. With no login barrier, you can begin by checking a profile and decide whether the estimated export fits your needs.",
] as const;

const heroAdvantages = [
  { label: "Public profiles only", icon: Globe },
  { label: "Clean CSV export", icon: FileCsv },
  { label: "No Instagram login required", icon: LockSimple },
  { label: "No extension or app install", icon: PuzzlePiece },
] as const;

const workflowSteps = [
  {
    number: "01",
    title: "Check the profile",
    icon: MagnifyingGlass,
    copy: "Normalize the handle and retrieve the public profile plus its follower count.",
  },
  {
    number: "02",
    title: "Review the estimate",
    icon: Receipt,
    copy: "See the estimated follower rows and your current Export Credits balance.",
  },
  {
    number: "03",
    title: "Start the export",
    icon: Export,
    copy: "Follower pages begin only after your confirmation, then the server prepares the CSV.",
  },
] as const;

export default async function Home() {
  const [freeExportEnabled, freeTrackingEnabled] = await Promise.all([
    getFreeExportEnabled(),
    getFreeTrackingEnabled(),
  ]);
  const bundleEnabled = isBundleCheckoutEnabled();
  const faqItems = getExportFaqItems(freeExportEnabled, bundleEnabled);
  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(getHomepageStructuredData(freeExportEnabled, bundleEnabled)) }}
      />
      <SiteHeader />

      <section id="top" className={`${exportMotion.hero} border-b border-[var(--line)]`}>
        <div className="mx-auto grid max-w-[1200px] items-center gap-6 px-4 pb-9 pt-9 sm:gap-8 sm:px-6 sm:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-x-12 lg:gap-y-10 lg:px-8 lg:py-20">
          <div className="w-full max-w-2xl justify-self-center">
            <h1 className="text-balance text-[clamp(2.375rem,5.2vw,4.5rem)] font-bold leading-[1.01] tracking-[-0.062em]">
              IG Follower <span className="block text-[var(--accent-strong)]">Export Tool</span>
            </h1>
            <p className="mt-3 max-w-lg text-base leading-6 text-[var(--muted)] sm:mt-5 sm:text-lg sm:leading-8">
              Check a public profile, review the export estimate, then export Instagram followers to CSV with no login required.
            </p>
            <ul className="mt-5 grid max-w-lg grid-cols-2 gap-2 text-xs font-medium leading-5 sm:mt-7 sm:gap-3 sm:text-sm">
              {heroAdvantages.map(({ label, icon: Icon }) => (
                <li key={label} className="flex min-h-12 items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 sm:gap-3 sm:px-3">
                  <span className={`${exportMotion.trustIcon} grid size-7 shrink-0 place-items-center rounded-full sm:size-8`}>
                    <Icon aria-hidden size={17} weight="duotone" />
                  </span>
                  {label}
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 sm:mt-7 sm:gap-x-4">
              <a
                href={freeExportEnabled ? "#instagram-handle" : "/pricing"}
                className="focus-ring inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)] dark:text-[#101512]"
              >
                {freeExportEnabled ? "Try it free" : "View Pricing"}
                <ArrowRight aria-hidden size={16} />
              </a>
              <p className="text-sm text-[var(--muted)]">{freeExportEnabled ? "Start with a free profile check." : "Use your Export Credits or choose a plan."}</p>
            </div>
          </div>
          <InstagramExporter />
        </div>
      </section>

      <section aria-labelledby="workflow-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="max-w-2xl">
          <h2 id="workflow-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Profile first, export second.</h2>
          <p className="mt-4 max-w-xl leading-7 text-[var(--muted)]">See the account and the export estimate before any follower page is requested.</p>
        </div>
        <ol className="mt-10 grid gap-4 md:grid-cols-3 md:gap-5">
          {workflowSteps.map((step) => {
            const StepIcon = step.icon;
            return (
              <li key={step.number} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
                <div className="flex items-center justify-between gap-4">
                  <span className="grid size-10 place-items-center rounded-full bg-[var(--accent-soft)] text-sm font-semibold tabular-nums text-[var(--accent)]">
                    {step.number}
                  </span>
                  <StepIcon aria-hidden size={24} weight="duotone" className="text-[var(--accent)]" />
                </div>
                <h3 className="mt-5 text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{step.copy}</p>
              </li>
            );
          })}
        </ol>
      </section>

      <PricingSection plansSupportingText={bundleEnabled
        ? freeTrackingEnabled ? "Free follower-count tracking · Pro Membership includes identity-level tracking" : "Pro Membership includes identity-level tracking"
        : freeTrackingEnabled ? "Free follower-count tracking · Identity-level Tracking from $4.99/week" : "Identity-level Tracking from $4.99/week"} />

      <section aria-labelledby="benefits-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <h2 id="benefits-heading" className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">Built for focused audience research.</h2>
        <div className="mt-10 grid gap-4 md:grid-cols-2 md:gap-5">
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8">
            <ShieldCheck aria-hidden size={28} weight="duotone" className="text-[var(--accent)]" />
            <h3 className="mt-5 text-xl font-semibold tracking-tight sm:text-2xl">Competitor analysis without hidden requests.</h3>
            <p className="mt-3 max-w-lg leading-7 text-[var(--muted)]">Review account size and the export estimate before any follower data is requested.</p>
          </div>
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8">
            <ArrowRight aria-hidden size={28} weight="duotone" className="text-[var(--accent)]" />
            <h3 className="mt-5 text-xl font-semibold tracking-tight sm:text-2xl">Audience lists for influencer marketing.</h3>
            <p className="mt-3 max-w-lg leading-7 text-[var(--muted)]">Download validated public fields in a spreadsheet-safe CSV for analysis and outreach planning.</p>
          </div>
        </div>
        <p className="mt-8 text-sm leading-6 text-[var(--muted)]">
          Need to compare follower identities over time? Try the{" "}
          <Link href="/unfollower-tracker" className="font-semibold text-[var(--accent)] underline-offset-4 hover:underline">Instagram Unfollower Tracker</Link>.
        </p>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm leading-6 font-semibold">
          <Link href="/following-viewer" className="text-[var(--accent)] underline-offset-4 hover:underline">instagram following viewer</Link>
          <Link href="/follower-tracker" className="text-[var(--accent)] underline-offset-4 hover:underline">instagram follower tracker</Link>
        </div>
      </section>

      <article aria-labelledby="guide-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="max-w-3xl">
          <h2 id="guide-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">How the IG follower export tool works</h2>
          <p className="mt-4 max-w-2xl leading-7 text-[var(--muted)]">A practical workflow for public profile research, transparent cost estimates, and CSV downloads.</p>
        </div>
        <ExportTutorialVideo />
        <div className="mt-10 max-w-3xl space-y-6">
          {longFormParagraphs.map((paragraph) => (
            <p key={paragraph} className="text-base leading-8 text-[var(--muted)]">{paragraph}</p>
          ))}
        </div>
      </article>

      <section id="faq" aria-labelledby="faq-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="max-w-4xl">
          <h2 id="faq-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">IG follower export tool FAQ</h2>
          <p className="mt-4 max-w-2xl leading-7 text-[var(--muted)]">
            Practical answers about browser access, mobile use, public account limits, safety, pricing, and export availability.
          </p>
          <div className="mt-8 space-y-3">
            {faqItems.map((faq) => (
              <details key={faq.question} className="group rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
                <summary className="focus-ring flex cursor-pointer list-none items-start justify-between gap-4 marker:hidden">
                  <h3 className="text-base font-semibold leading-6 sm:text-lg">{faq.question}</h3>
                  <CaretDown aria-hidden size={18} weight="bold" className="mt-0.5 shrink-0 text-[var(--muted)] transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <p className="mt-3 max-w-3xl whitespace-pre-line leading-7 text-[var(--muted)]">{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="cta-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-6 py-14 text-center sm:px-10 sm:py-16">
          <h2 id="cta-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">{freeExportEnabled ? "Start with a free profile check." : "Choose an export plan."}</h2>
          <p className="mx-auto mt-4 max-w-xl leading-7 text-[var(--muted)]">Enter a public Instagram username, review the estimate, and decide when to start the export.</p>
          <a href={freeExportEnabled ? "#instagram-handle" : "/pricing"} className="focus-ring mt-7 inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl bg-[var(--accent)] px-7 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]">
            {freeExportEnabled ? "Try it free" : "View Pricing"}
          </a>
        </div>
      </section>

      <SiteFooter />

    </main>
  );
}
