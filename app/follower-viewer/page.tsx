import type { Metadata } from "next";
import Link from "next/link";
import { RelatedReading } from "@/components/related-reading";

import exportMotion from "@/components/export-motion.module.css";
import { InstagramExporter } from "@/components/instagram-exporter";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { getFreeExportEnabled } from "@/lib/free-export";
import { EXPORT_JOB_DOWNLOAD_HOURS } from "@/lib/export-jobs/constants";
import { paidPlans } from "@/lib/pricing";
import { siteName, siteUrl } from "@/lib/site";
import { serializeJsonLd } from "@/lib/structured-data";

const title = "Instagram Follower Viewer — View Public Follower Lists";
const heading = "Instagram Follower Viewer";
const description = "View a public Instagram account’s available followers in your browser. Check the profile, browse follower rows, and download the CSV. No Instagram login.";
const path = "/follower-viewer";
const url = new URL(path, siteUrl).href;

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: url },
  robots: { index: true, follow: true },
  openGraph: { type: "website", title, description, url, siteName },
  twitter: { card: "summary", title, description },
};

const steps = [
  ["Check the profile", "Enter a public username or Instagram URL and verify that you have the right account."],
  ["Review and open the list", "Review the row estimate, complete bot verification and choose View Follower List."],
  ["Browse or save the result", "Read the available follower rows in pages or download the same result as a CSV."],
] as const;

const features = [
  ["Profile check first", "See the public account and its follower count before fetching a list."],
  ["Results in your browser", "Move through the saved result page by page after the check finishes."],
  ["Available public fields", "See usernames and any additional public fields supplied for those accounts."],
  ["Spreadsheet-ready CSV", "Save the delivered rows for sorting and review in a spreadsheet."],
] as const;

const useCases = [
  ["Audience research", "Review a sample of the public accounts following a creator or brand."],
  ["Campaign planning", "Use a saved list as a reference when preparing outreach or partnership research."],
  ["Profile verification", "Confirm you have the intended account and inspect the handles in the rows available."],
  ["Spreadsheet review", "Compare lists you have permission to use and keep a dated copy for your records."],
] as const;

const reasons = [
  ["Public accounts", "The tool works with follower data available for public profiles."],
  ["Confirmed requests", "The list is fetched after you review the account and confirm."],
  ["Shared Export Credits", "The same balance covers the viewer, follower exports and following rows."],
  ["Clear limits", "The result reports the rows delivered, even when availability or allowance limits the list."],
] as const;

const faq = [
  { question: "What does an Instagram follower viewer show?", answer: "It shows available accounts that follow the public profile you checked, along with any additional public fields supplied for those rows." },
  { question: "Can I view the followers of a private account?", answer: "The viewer only supports public Instagram profiles and retrieves the follower data available for those profiles." },
  { question: "Do I need to sign in to Instagram or install anything?", answer: "You can check a public username or Instagram profile URL in your browser. The tool does not ask for your Instagram login or password." },
  { question: "Why are there fewer rows than the profile’s follower count?", answer: "The profile count and the accessible list are different. Instagram visibility, your Export Credits and the limits of a single job can affect the number of rows delivered." },
  { question: "Do I use more credits to turn to the next page?", answer: "The viewer pages through the same saved result. Browsing those rows or downloading the CSV for that result does not consume more Export Credits." },
  { question: "How long is a result available?", answer: `A completed follower result is available for ${EXPORT_JOB_DOWNLOAD_HOURS} hours. Save the CSV during that window if you need it later.` },
  { question: "Can I check which accounts a profile follows?", answer: "A follower list shows who follows the profile. Use the Instagram Following Viewer to check the accounts that profile follows." },
  { question: "Does the follower list show who stopped following?", answer: "The viewer shows the rows returned for one check. To identify changes, use the Unfollower Tracker to compare eligible public follower snapshots over time." },
] as const;

const section = "mx-auto max-w-6xl px-5 py-10 sm:py-14";
const sectionTitle = "text-2xl font-semibold tracking-tight sm:text-3xl";
const body = "leading-7 text-[var(--muted)]";
const textLink = "focus-ring font-semibold text-[var(--accent-strong)] underline underline-offset-4";

export default async function FollowerViewerPage() {
  const freeExportEnabled = await getFreeExportEnabled();
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: heading,
        description,
        applicationCategory: "UtilitiesApplication",
        operatingSystem: "Web",
        url,
        ...(freeExportEnabled ? { offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } } : {}),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: siteUrl.href },
          { "@type": "ListItem", position: 2, name: heading, item: url },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: faq.map(({ question, answer }) => ({
          "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer },
        })),
      },
    ],
  };

  return (
    <main className={exportMotion.homeTheme}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }} />
      <SiteHeader appearance="export-home" />
      <section id="follower-viewer-tool" className={exportMotion.hero}>
        <div className="mx-auto max-w-6xl px-5 pb-14 pt-12 sm:pb-20 sm:pt-16">
          <header className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-bold tracking-[-0.045em] sm:text-6xl">{heading}</h1>
            <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-[var(--muted)] sm:text-lg">{description}</p>
            <p className="mt-4 text-sm font-medium text-[var(--muted)]">No login needed · No password · Nothing to install</p>
          </header>
          <div className="mt-8 grid grid-cols-1 gap-5">
            <InstagramExporter browseFollowers />
          </div>
        </div>
      </section>

      <section className={section}>
        <h2 className={sectionTitle}>How to view an Instagram follower list</h2>
        <ol className="mt-6 grid gap-4 md:grid-cols-3">
          {steps.map(([name, detail], index) => (
            <li key={name} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <h3 className="text-lg font-semibold">{index + 1}. {name}</h3>
              <p className={`mt-2 ${body}`}>{detail}</p>
            </li>
          ))}
        </ol>
      </section>

      {([
        ["What the follower viewer shows", features],
        ["Ways to use a public follower list", useCases],
      ] as const).map(([name, entries]) => (
        <section className={section} key={name}>
          <h2 className={sectionTitle}>{name}</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {entries.map(([title, detail]) => (
              <div key={title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
                <h3 className="text-lg font-semibold">{title}</h3>
                <p className={`mt-2 ${body}`}>{detail}</p>
              </div>
            ))}
          </div>
        </section>
      ))}

      <section className={section}>
        <h2 className={sectionTitle}>Browse the list or save a CSV</h2>
        <table className="mt-6 w-full max-w-3xl border-collapse text-left text-sm sm:text-base">
          <thead>
            <tr className="border-b border-[var(--line)]">
              <th scope="col" className="py-3 pr-4">Option</th>
              <th scope="col" className="py-3">What you can do</th>
            </tr>
          </thead>
          <tbody className="text-[var(--muted)]">
            <tr className="border-b border-[var(--line)]">
              <th scope="row" className="py-3 pr-4 text-[var(--text)]">Browser list</th>
              <td className="py-3">View the saved rows in this page, with no app to install.</td>
            </tr>
            <tr className="border-b border-[var(--line)]">
              <th scope="row" className="py-3 pr-4 text-[var(--text)]">CSV download</th>
              <td className="py-3">Keep a copy of the same result for spreadsheet work.</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className={section}>
        <h2 className={sectionTitle}>Plans and Export Credits</h2>
        <div className="mt-6 grid max-w-3xl gap-4 sm:grid-cols-2">
          {freeExportEnabled && (
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <h3 className="text-lg font-semibold">Free · $0</h3>
              <p className={`mt-2 ${body}`}>Eligible new users start with 20 shared Export Credits for up to 200 rows.</p>
            </div>
          )}
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <h3 className="text-lg font-semibold">Pro · {paidPlans.pro_49.priceLabel}</h3>
            <p className={`mt-2 ${body}`}>Use your shared monthly allowance for follower and following rows.</p>
          </div>
        </div>
        <Link href="/pricing#export-pricing" className={`mt-5 inline-block ${textLink}`}>See export plans</Link>
      </section>

      <section className={section}>
        <h2 className={sectionTitle}>Why use this Instagram follower viewer?</h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2">
          {reasons.map(([name, detail]) => (
            <li className="border-t border-[var(--line)] pt-3" key={name}>
              <h3 className="text-lg font-semibold">{name}</h3>
              <p className={`mt-1 ${body}`}>{detail}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className={section} aria-labelledby="follower-viewer-faq">
        <h2 id="follower-viewer-faq" className={sectionTitle}>Instagram Follower Viewer FAQ</h2>
        <div className="mt-6 space-y-3">
          {faq.map(({ question, answer }) => (
            <details key={question} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-5 py-4">
              <summary className="focus-ring cursor-pointer"><h3 className="inline font-semibold">{question}</h3></summary>
              <p className={`mt-3 ${body}`}>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <RelatedReading page="/follower-viewer" />
      <section className={section}>
        <h2 className={sectionTitle}>Check a public Instagram profile</h2>
        <a href="#instagram-handle" className="focus-ring mt-5 inline-flex min-h-11 items-center rounded-xl bg-[var(--accent)] px-5 py-2 font-semibold text-white dark:text-[#101512]">View Followers</a>
        <p className={`mt-5 ${body}`}>
          To see accounts a profile follows, open the{" "}<Link href="/following-viewer" className={textLink}>Instagram Following Viewer</Link>.
        </p>
      </section>
      <SiteFooter />
    </main>
  );
}
