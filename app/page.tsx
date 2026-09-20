import {
  ArrowRight,
  Export,
  FileCsv,
  MagnifyingGlass,
  Receipt,
  ShieldCheck,
} from "@phosphor-icons/react/dist/ssr";
import Image from "next/image";
import Link from "next/link";

import { InstagramExporter } from "@/components/instagram-exporter";
import { PricingSection } from "@/components/pricing-section";
import { SiteFooter } from "@/components/site-footer";
import { SiteLogo } from "@/components/site-logo";
import { faqItems } from "@/lib/faq";
import { homepageStructuredData, serializeJsonLd } from "@/lib/structured-data";

const longFormParagraphs = [
  "An IG follower export tool helps turn a public Instagram audience into a CSV that is easier to review, filter, and compare. Instead of asking for an Instagram password or account connection, this tool starts with a public profile check. You can enter a username, an @username, or an Instagram profile URL. The input is normalized before the server requests profile information, so the workflow stays simple even when the original handle format varies.",
  "The profile-first workflow is important because follower exports can require several paginated requests. A profile check returns the target account's follower count and the public profile fields made available by SocialCrawl. The page then shows an estimated number of follower pages and estimated credits. These values are clearly labeled as estimates because cached responses, actual page sizes, and available pages can affect the final result. No follower page is requested until you explicitly select Start export.",
  "After confirmation, the server requests Instagram follower pages through SocialCrawl and follows the cursor returned with each response. The export stops when there are no more pages, when the configured page limit is reached, or when the server time budget is close. Completed and partial exports both report the actual pages fetched, follower rows collected, and credits reported by the provider. The resulting CSV is generated on the server and protected against common spreadsheet formula injection risks.",
  "For influencer marketing, a CSV can support audience research and campaign planning. For competitor analysis, it can provide a structured starting point for reviewing public follower information across normal spreadsheet workflows. The tool only exports fields that are present in the provider response, so optional values may be empty. Private Instagram accounts cannot be exported, and the service does not promise unlimited or complete exports. With no login barrier, you can begin by checking a profile and decide whether the estimated export fits your needs.",
] as const;

export default function Home() {
  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(homepageStructuredData) }}
      />
      <header className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <SiteLogo />
        <nav aria-label="Main navigation" className="flex items-center gap-5 text-sm font-medium text-[var(--muted)]">
          <Link href="/follower-tracker" className="focus-ring transition hover:text-[var(--text)]">Follower Tracker</Link>
          <a href="#pricing" className="focus-ring transition hover:text-[var(--text)]">Pricing</a>
          <a href="#credits" className="focus-ring transition hover:text-[var(--text)]">Credits</a>
          <a href="#faq" className="focus-ring transition hover:text-[var(--text)]">FAQ</a>
        </nav>
      </header>

      <section id="top" className="mx-auto grid min-h-[calc(100dvh-4rem)] max-w-7xl items-center gap-10 px-4 py-10 sm:px-6 md:grid-cols-[1.08fr_0.92fr] md:py-14 lg:gap-16 lg:px-8">
        <div className="min-w-0">
          <h1 className="max-w-3xl text-4xl font-semibold leading-[1.02] tracking-[-0.045em] sm:text-5xl lg:text-6xl">
            IG Follower Export Tool
          </h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-[var(--muted)] sm:text-lg">
            Check a public profile, review estimated credits, then export Instagram followers to CSV with no login required.
          </p>
          <InstagramExporter />
        </div>

        <div className="relative hidden min-h-[520px] overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-[0_24px_80px_var(--shadow)] md:block">
          <Image
            src="/audience-export-visual.png"
            alt="Public Instagram audience data organized into rows for CSV export"
            fill
            priority
            quality={75}
            sizes="(max-width: 1024px) 42vw, 540px"
            className="object-cover"
          />
          <div className="absolute inset-x-5 bottom-5 rounded-2xl border border-white/30 bg-[#f6f8f5]/88 p-4 text-[#16201b] shadow-[0_16px_48px_rgba(18,44,31,0.16)] backdrop-blur-md">
            <div className="flex items-center gap-3">
              <FileCsv aria-hidden size={24} weight="duotone" className="text-[#176b4d]" />
              <div>
                <p className="font-semibold">Public fields, clean CSV</p>
                <p className="mt-0.5 text-sm text-[#526058]">Only data returned by the API is exported.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="workflow-heading" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <div className="max-w-2xl">
          <h2 id="workflow-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Profile first, export second.</h2>
          <p className="mt-4 max-w-xl leading-7 text-[var(--muted)]">See the account and estimated cost before any follower page is requested.</p>
        </div>
        <ol className="mt-10 grid gap-0 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] md:grid-cols-[0.85fr_1.05fr_1.1fr]">
          <li className="p-6 sm:p-8">
            <MagnifyingGlass aria-hidden size={26} weight="duotone" className="text-[var(--accent)]" />
            <h3 className="mt-5 text-xl font-semibold">Check the profile</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Normalize the handle and retrieve the public profile plus its follower count.</p>
          </li>
          <li className="border-t border-[var(--line)] p-6 sm:p-8 md:border-l md:border-t-0">
            <Receipt aria-hidden size={26} weight="duotone" className="text-[var(--accent)]" />
            <h3 className="mt-5 text-xl font-semibold">Review the estimate</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">See estimated pages, follower credits, total credits, and the current export cap.</p>
          </li>
          <li className="border-t border-[var(--line)] p-6 sm:p-8 md:border-l md:border-t-0">
            <Export aria-hidden size={26} weight="duotone" className="text-[var(--accent)]" />
            <h3 className="mt-5 text-xl font-semibold">Start the export</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Follower pages begin only after your confirmation, then the server prepares the CSV.</p>
          </li>
        </ol>
      </section>

      <PricingSection />

      <section aria-labelledby="benefits-heading" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <h2 id="benefits-heading" className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">Built for focused audience research.</h2>
        <div className="mt-10 grid gap-12 md:grid-cols-2 md:gap-20">
          <div>
            <ShieldCheck aria-hidden size={34} weight="duotone" className="text-[var(--accent)]" />
            <h3 className="mt-5 text-2xl font-semibold tracking-tight">Competitor analysis without hidden requests.</h3>
            <p className="mt-4 max-w-lg leading-7 text-[var(--muted)]">Review account size and the maximum estimated cost before follower pagination starts.</p>
          </div>
          <div className="md:pt-20">
            <ArrowRight aria-hidden size={34} weight="duotone" className="text-[var(--accent)]" />
            <h3 className="mt-5 text-2xl font-semibold tracking-tight">Audience lists for influencer marketing.</h3>
            <p className="mt-4 max-w-lg leading-7 text-[var(--muted)]">Download validated public fields in a spreadsheet-safe CSV for analysis and outreach planning.</p>
          </div>
        </div>
      </section>

      <section id="credits" aria-labelledby="credits-heading" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <div className="max-w-2xl">
          <h2 id="credits-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Know the credit limit before export.</h2>
          <p className="mt-4 max-w-xl text-base leading-7 text-[var(--muted)]">Profile lookup costs 1 credit. Follower pages are estimated at 5 credits each and stop at the server limit.</p>
        </div>
        <div className="mt-10 grid gap-5 md:grid-cols-[0.8fr_1.2fr]">
          <div className="rounded-2xl bg-[var(--accent)] p-7 text-white dark:text-[#101512] sm:p-9">
            <p className="text-sm font-semibold">Profile check</p>
            <p className="mt-8 text-5xl font-semibold tracking-tight">1</p>
            <p className="mt-2 text-sm opacity-80">credit per live request</p>
          </div>
          <div className="grid gap-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7 sm:grid-cols-[auto_1fr] sm:items-end sm:p-9">
            <div>
              <p className="text-sm font-semibold text-[var(--muted)]">Follower pages</p>
              <p className="mt-8 text-5xl font-semibold tracking-tight">5</p>
              <p className="mt-2 text-sm text-[var(--muted)]">estimated credits per live page</p>
            </div>
            <p className="max-w-sm text-base leading-7 text-[var(--muted)]">Cached SocialCrawl responses may report zero actual credits. The completed export uses the response value, not page count times five.</p>
          </div>
        </div>
      </section>

      <article aria-labelledby="guide-heading" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <div className="max-w-3xl">
          <h2 id="guide-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">How the IG follower export tool works</h2>
          <p className="mt-4 max-w-2xl leading-7 text-[var(--muted)]">A practical workflow for public profile research, transparent cost estimates, and CSV downloads.</p>
        </div>
        <div className="mt-10 columns-1 gap-12 text-[var(--muted)] md:columns-2">
          {longFormParagraphs.map((paragraph) => (
            <p key={paragraph} className="mb-6 break-inside-avoid text-base leading-8">{paragraph}</p>
          ))}
        </div>
      </article>

      <section id="faq" aria-labelledby="faq-heading" className="mx-auto max-w-4xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <h2 id="faq-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">IG follower export tool FAQ</h2>
        <p className="mt-4 max-w-2xl leading-7 text-[var(--muted)]">
          Practical answers about browser access, mobile use, public account limits, safety, pricing, and export availability.
        </p>
        <div className="mt-8 space-y-3">
          {faqItems.map((faq) => (
            <details key={faq.question} className="group rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
              <summary className="focus-ring cursor-pointer list-none marker:hidden">
                <h2 className="pr-8 text-base font-semibold leading-6 sm:text-lg">{faq.question}</h2>
              </summary>
              <p className="mt-3 max-w-3xl whitespace-pre-line leading-7 text-[var(--muted)]">{faq.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="cta-heading" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        <div className="rounded-2xl bg-[var(--accent-soft)] px-6 py-14 text-center sm:px-10 sm:py-20">
          <h2 id="cta-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Start with a free profile check.</h2>
          <p className="mx-auto mt-4 max-w-xl leading-7 text-[var(--muted)]">Enter a public Instagram username, review the estimate, and decide when to start the export.</p>
          <a href="#instagram-handle" className="focus-ring mt-7 inline-flex items-center justify-center whitespace-nowrap rounded-full bg-[var(--accent)] px-7 py-3.5 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]">
            Try it free
          </a>
        </div>
      </section>

      <SiteFooter />

    </main>
  );
}
