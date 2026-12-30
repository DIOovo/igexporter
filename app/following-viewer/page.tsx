import type { Metadata } from "next";
import Link from "next/link";
import { RelatedReading } from "@/components/related-reading";
import exportMotion from "@/components/export-motion.module.css";
import { Briefcase, CaretDown, Check, DownloadSimple, Eye, FileCsv, ListMagnifyingGlass, LockSimple, MagnifyingGlass, ShieldCheck, Users } from "@phosphor-icons/react/dist/ssr";

import { FollowingViewer, FollowingViewerFinalCta, FollowingViewerUpgradeButton } from "@/components/following-viewer";
import { RestoreAccess } from "@/components/restore-access";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { getFollowingViewerFaqItems, followingViewerMeta, getFollowingViewerStructuredData } from "@/lib/following-viewer/faq";
import { getFreeExportEnabled } from "@/lib/free-export";
import { paidPlans } from "@/lib/pricing";
import { serializeJsonLd } from "@/lib/structured-data";

const exportToolHref = "/#instagram-handle";
const exportToolLinkClassName = "focus-ring text-[var(--accent)] underline underline-offset-4";
const followerViewerFaqLinkText = "instagram follower viewer";

export async function generateMetadata(): Promise<Metadata> {
  const enabled = await getFreeExportEnabled();
  const description = enabled ? followingViewerMeta.description : followingViewerMeta.description.replace(" Free to start.", "");
  return {
  title: followingViewerMeta.title,
  description,
  alternates: { canonical: followingViewerMeta.url },
  robots: { index: true, follow: true },
  openGraph: { type: "website", url: followingViewerMeta.url, title: followingViewerMeta.title, description },
  twitter: { card: "summary_large_image", title: followingViewerMeta.title, description, images: ["/audience-export-visual.png"] },
};
}

const howSteps = [
  { title: "Enter a username", body: "Paste any public Instagram username.", icon: MagnifyingGlass },
  { title: "View the public following list", body: "We read the account's publicly available following data and show the available rows in your browser.", icon: Eye },
  { title: "Download CSV when needed", body: "Pro users can download the rows available to them as a CSV file.", icon: FileCsv },
] as const;

const features = [
  { title: "Following List Viewer", body: "Browse the public accounts a profile follows directly in your browser.", icon: ListMagnifyingGlass },
  { title: "No Instagram Login", body: "No login, no password, nothing to install.", icon: LockSimple },
  { title: "Download CSV", body: "Download available following rows with username, full name and verification status.", icon: DownloadSimple },
  { title: "Repeat Checks", body: "Revisit public accounts without installing an app. Same-day results use the latest cached list available for that day.", icon: ShieldCheck },
] as const;

const useCases = [
  ["Competitor Research", "See which public accounts a competitor follows and explore relationships relevant to your research."],
  ["Influencer Research", "Review public following relationships when evaluating creators and partnerships."],
  ["Creator Discovery", "Use public following lists as another signal for finding accounts in a niche."],
  ["Recruitment & PR Research", "Review publicly visible account relationships when researching people, brands and organizations."],
] as const;

const comparison = [
  ["Install", "May require an app", "Nothing — runs in your browser"],
  ["Instagram login", "May be requested", "Never"],
  ["Public accounts", "Varies", "Public accounts only"],
  ["CSV", "Varies", "Available on Pro"],
  ["Password", "May be requested", "Never"],
] as const;

const reasons = [
  ["No App, Ever", "Nothing to download. Use the tool directly in your browser."],
  ["Public Data Only", "We use publicly available profile and following information. Private account lists are not accessible."],
  ["Built for Research", "Browse public following relationships without giving us an Instagram password."],
  ["Download Your Data", "Pro users can download the following rows available to them as CSV."],
] as const;

export default async function FollowingViewerPage() {
  const enabled = await getFreeExportEnabled();
  const followingViewerFaqItems = getFollowingViewerFaqItems(enabled);
  const followingViewerStructuredData = getFollowingViewerStructuredData(enabled);
  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(followingViewerStructuredData) }} />
      <SiteHeader />

      <section id="following-viewer-tool" className={`${exportMotion.hero} scroll-mt-24 px-5 pb-14 pt-12 sm:px-6 sm:pb-16 sm:pt-16 lg:pb-20`}><div className="mx-auto max-w-3xl text-center"><p className="text-sm font-semibold text-[var(--accent)]">Public accounts only</p><h1 className={`${exportMotion.pageTitle} mt-4 text-4xl sm:text-5xl lg:text-6xl`}>Instagram Following Viewer</h1><p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-[var(--muted)] sm:text-lg sm:leading-8">Browse a public Instagram account&apos;s following list. Looking for a follower viewer? You can{" "}<Link href={exportToolHref} className={exportToolLinkClassName}>see who follows this account</Link> in the available follower records. No login, no password, nothing to install.</p><div className="mx-auto mt-8 max-w-2xl"><FollowingViewer /></div></div></section>

      <section aria-labelledby="how-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20"><div className="max-w-2xl"><h2 id="how-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">How to check someone&apos;s following list</h2></div><ol className="mt-10 grid gap-4 md:grid-cols-3 md:gap-5">{howSteps.map((step, index) => { const Icon = step.icon; return <li key={step.title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"><div className="flex items-center justify-between gap-4"><span className="grid size-10 place-items-center rounded-full bg-[var(--accent-soft)] text-sm font-semibold tabular-nums text-[var(--accent)]">0{index + 1}</span><Icon aria-hidden size={24} weight="duotone" className="text-[var(--accent)]" /></div><h3 className="mt-5 text-lg font-semibold">{step.title}</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{step.body}</p></li>; })}</ol></section>

      <section aria-labelledby="features-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20"><div className="max-w-2xl"><h2 id="features-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">A focused Instagram following checker</h2></div><div className="mt-10 grid gap-4 sm:grid-cols-2 sm:gap-5">{features.map((feature) => { const Icon = feature.icon; return <article key={feature.title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"><Icon aria-hidden size={26} weight="duotone" className="text-[var(--accent)]" /><h3 className="mt-5 text-lg font-semibold">{feature.title}</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{feature.body}</p></article>; })}</div></section>

      <section aria-labelledby="uses-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20"><div className="max-w-2xl"><p className="text-sm font-semibold text-[var(--accent)]">Research workflows</p><h2 id="uses-heading" className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Ways to use public following lists</h2></div><div className="mt-10 grid gap-4 md:grid-cols-2 md:gap-5">{useCases.map(([title, body], index) => <article key={title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">{index < 2 ? <Users aria-hidden size={26} weight="duotone" className="text-[var(--accent)]" /> : <Briefcase aria-hidden size={26} weight="duotone" className="text-[var(--accent)]" />}<h3 className="mt-5 text-lg font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{body}</p></article>)}</div></section>

      <section aria-labelledby="comparison-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20"><h2 id="comparison-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">A browser-based Instagram following viewer</h2><div className="mt-10 overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)]"><table className="w-full min-w-[680px] text-left"><thead className="border-b border-[var(--line)] text-sm text-[var(--muted)]"><tr>{["Feature","App-based approach","This Following Viewer"].map((head) => <th key={head} className="px-5 py-4 font-medium">{head}</th>)}</tr></thead><tbody>{comparison.map((row) => <tr key={row[0]} className="border-b border-[var(--line)] last:border-0">{row.map((cell) => <td key={cell} className="px-5 py-4 text-sm first:font-semibold">{cell}</td>)}</tr>)}</tbody></table></div></section>

      <section aria-labelledby="pricing-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20"><div className="max-w-2xl"><p className="text-sm font-semibold text-[var(--accent)]">Simple access</p><h2 id="pricing-heading" className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{enabled ? "Start free, use Pro for repeat research" : "Choose a plan for your research"}</h2></div><div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2">{enabled && <article className="flex min-h-full flex-col rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"><p className="text-sm font-semibold text-[var(--muted)]">Free</p><p className="mt-5 text-4xl font-semibold tracking-tight">$0</p><p className="mt-4 flex-1 text-sm leading-6 text-[var(--muted)]">View up to 200 following rows with your 20 free Export Credits. No signup required.</p><a href="#following-viewer-tool" className="focus-ring mt-7 inline-flex h-12 w-full items-center justify-center whitespace-nowrap rounded-xl border border-[var(--line)] bg-[var(--surface)] px-5 font-semibold transition hover:border-[var(--accent)]">Try it free</a></article>}<article className="flex min-h-full flex-col rounded-2xl border border-[var(--accent)] bg-[var(--surface)] p-6 sm:p-7"><p className="text-sm font-semibold text-[var(--muted)]">Pro</p><p className="mt-5 text-4xl font-semibold tracking-tight">${paidPlans.pro_49.price}<span className="text-base font-normal text-[var(--muted)]">/month</span></p><p className="mt-4 flex-1 text-sm leading-6 text-[var(--muted)]">2,500 Export Credits per month (25,000 rows), multiple public accounts and CSV download. No account-count cap. Monthly allowance applies.</p><div className="mt-7"><FollowingViewerUpgradeButton /></div></article></div><div className="mt-6 text-center text-sm leading-6 text-[var(--muted)]"><span>Already purchased?</span> <RestoreAccess /></div></section>

      <section aria-labelledby="why-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20"><h2 id="why-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Why choose this Following Viewer</h2><div className="mt-10 grid gap-4 sm:grid-cols-2 sm:gap-5">{reasons.map(([title, body]) => <article key={title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"><Check aria-hidden weight="bold" className="text-[var(--accent)]" /><h3 className="mt-4 text-lg font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{body}</p></article>)}</div><div className="mt-8 flex flex-wrap gap-5 text-sm font-semibold"><Link href="/" className="focus-ring text-[var(--accent)]">Instagram follower CSV tool</Link><Link href="/follower-tracker" className="focus-ring text-[var(--accent)]">Follower Tracker</Link><Link href="/pricing" className="focus-ring text-[var(--accent)]">Pricing</Link></div></section>

      <section aria-labelledby="faq-heading" className="mx-auto max-w-[1200px] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-4xl">
          <h2 id="faq-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Instagram Following Viewer FAQ</h2>
          <div className="mt-8 space-y-3">
            {followingViewerFaqItems.map((item) => {
              const linkStart = item.answer.indexOf(followerViewerFaqLinkText);
              return (
                <details key={item.question} className="group rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
                  <summary className="focus-ring flex cursor-pointer list-none items-start justify-between gap-4 font-semibold marker:hidden">
                    <span>{item.question}</span>
                    <CaretDown aria-hidden size={18} weight="bold" className="mt-0.5 shrink-0 text-[var(--muted)] transition-transform duration-200 group-open:rotate-180" />
                  </summary>
                  <p className="mt-3 leading-7 text-[var(--muted)]">
                    {linkStart === -1 ? item.answer : (
                      <>
                        {item.answer.slice(0, linkStart)}
                        <Link href={exportToolHref} className={exportToolLinkClassName}>{followerViewerFaqLinkText}</Link>
                        {item.answer.slice(linkStart + followerViewerFaqLinkText.length)}
                      </>
                    )}
                  </p>
                </details>
              );
            })}
          </div>
        </div>
      </section>

      <RelatedReading page="/following-viewer" />
      <section aria-labelledby="related-tools-heading" className="mx-auto max-w-[1200px] px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8 lg:pb-20">
        <div className="mx-auto max-w-4xl">
          <h2 id="related-tools-heading" className="text-2xl font-semibold tracking-tight">Related tools</h2>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            For changes in the accounts following your profile, compare complete snapshots to{" "}
            <Link href="/unfollower-tracker" className={exportToolLinkClassName}>see who unfollowed you on Instagram</Link>.
          </p>
          <div className="mt-5 flex flex-wrap gap-5 text-sm font-semibold">
            <Link href="/follower-tracker" className="focus-ring text-[var(--accent)]">Follower Tracker</Link>
            <Link href="/unfollower-tracker" className="focus-ring text-[var(--accent)]">Unfollower Tracker</Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8 lg:pb-20"><div className="mx-auto max-w-4xl rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-6 py-14 text-center sm:px-10 sm:py-16"><h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Ready to view a public following list?</h2><p className="mx-auto mt-4 max-w-xl leading-7 text-[var(--muted)]">Check a public following list here, or use the{" "}<Link href={exportToolHref} className={exportToolLinkClassName}>follower viewer</Link> on our export page to see who follows the account.</p><p className="mt-3 text-sm leading-6 text-[var(--muted)]">No app · No login · Password-free</p><div className="mt-7"><FollowingViewerFinalCta /></div></div></section>

      <SiteFooter />
    </main>
  );
}
