import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Briefcase, Check, DownloadSimple, Eye, FileCsv, ListMagnifyingGlass, LockSimple, MagnifyingGlass, ShieldCheck, Users } from "@phosphor-icons/react/dist/ssr";

import { FollowingViewer, FollowingViewerFinalCta, FollowingViewerUpgradeButton } from "@/components/following-viewer";
import { RestoreAccess } from "@/components/restore-access";
import { followingViewerFaqItems, followingViewerMeta, followingViewerStructuredData } from "@/lib/following-viewer/faq";
import { paidPlans } from "@/lib/pricing";
import { serializeJsonLd } from "@/lib/structured-data";

export const metadata: Metadata = {
  title: followingViewerMeta.title,
  description: followingViewerMeta.description,
  alternates: { canonical: followingViewerMeta.url },
  robots: { index: true, follow: true },
  openGraph: { type: "website", url: followingViewerMeta.url, title: followingViewerMeta.title, description: followingViewerMeta.description },
};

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

export default function FollowingViewerPage() {
  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(followingViewerStructuredData) }} />
      <header className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link href="/" aria-label="Home" className="focus-ring flex items-center gap-2 font-semibold tracking-tight"><Image src="/logo-mark.svg" alt="" width={30} height={30} /><span>IG Tools</span></Link>
        <nav aria-label="Site navigation" className="flex items-center gap-4 text-sm font-medium text-[var(--muted)]"><Link href="/follower-tracker" className="focus-ring hover:text-[var(--text)]">Follower Tracker</Link><Link href="/#pricing" className="focus-ring hover:text-[var(--text)]">Plans</Link></nav>
      </header>

      <section id="following-viewer-tool" className="mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6 md:pb-24 md:pt-16 lg:px-8"><div className="mx-auto max-w-3xl text-center"><p className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">Public accounts only</p><h1 className="mt-4 text-4xl font-semibold leading-[1.04] tracking-[-0.045em] sm:text-6xl">Instagram Following Viewer</h1><p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-[var(--muted)] sm:text-lg">See the public list of accounts any public profile follows. No login, no password, nothing to install.</p><div className="mx-auto mt-8 max-w-2xl"><FollowingViewer /></div></div></section>

      <section aria-labelledby="how-heading" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 id="how-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">How to check someone&apos;s following list</h2><ol className="mt-10 grid overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] md:grid-cols-3">{howSteps.map((step, index) => { const Icon = step.icon; return <li key={step.title} className={`p-6 sm:p-8 ${index ? "border-t border-[var(--line)] md:border-l md:border-t-0" : ""}`}><Icon aria-hidden size={28} weight="duotone" className="text-[var(--accent)]" /><p className="mt-5 text-xs font-semibold text-[var(--accent)]">0{index + 1}</p><h3 className="mt-2 text-xl font-semibold">{step.title}</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{step.body}</p></li>; })}</ol></section>

      <section aria-labelledby="features-heading" className="bg-[var(--surface-strong)]"><div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 id="features-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">A focused Instagram following checker</h2><div className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--line)] sm:grid-cols-2">{features.map((feature) => { const Icon = feature.icon; return <article key={feature.title} className="bg-[var(--surface)] p-6 sm:p-8"><Icon aria-hidden size={28} weight="duotone" className="text-[var(--accent)]" /><h3 className="mt-5 text-xl font-semibold">{feature.title}</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{feature.body}</p></article>; })}</div></div></section>

      <section aria-labelledby="uses-heading" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><div className="max-w-2xl"><p className="text-sm font-semibold text-[var(--accent)]">Research workflows</p><h2 id="uses-heading" className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Ways to use public following lists</h2></div><div className="mt-10 grid gap-4 md:grid-cols-2">{useCases.map(([title, body], index) => <article key={title} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8">{index < 2 ? <Users aria-hidden size={26} className="text-[var(--accent)]" /> : <Briefcase aria-hidden size={26} className="text-[var(--accent)]" />}<h3 className="mt-5 text-xl font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{body}</p></article>)}</div></section>

      <section aria-labelledby="comparison-heading" className="bg-[var(--surface-strong)]"><div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 id="comparison-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">A browser-based Instagram following viewer</h2><div className="mt-10 overflow-x-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)]"><table className="w-full min-w-[680px] text-left"><thead className="border-b border-[var(--line)] text-sm text-[var(--muted)]"><tr>{["Feature","App-based approach","This Following Viewer"].map((head) => <th key={head} className="px-5 py-4 font-medium">{head}</th>)}</tr></thead><tbody>{comparison.map((row) => <tr key={row[0]} className="border-b border-[var(--line)] last:border-0">{row.map((cell) => <td key={cell} className="px-5 py-4 text-sm first:font-semibold">{cell}</td>)}</tr>)}</tbody></table></div></div></section>

      <section aria-labelledby="pricing-heading" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><div className="max-w-2xl"><p className="text-sm font-semibold text-[var(--accent)]">Simple access</p><h2 id="pricing-heading" className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Start free, use Pro for repeat research</h2></div><div className="mt-10 grid gap-5 md:grid-cols-2"><article className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7"><p className="text-lg font-semibold">Free</p><p className="mt-4 text-4xl font-semibold">$0</p><p className="mt-5 leading-7 text-[var(--muted)]">View up to 500 following rows using your site&apos;s free row allowance. No signup required.</p><a href="#following-viewer-tool" className="focus-ring mt-7 inline-flex w-full justify-center rounded-full border border-[var(--line)] px-5 py-3 font-semibold">Try it free</a></article><article className="rounded-2xl border-2 border-[var(--accent)] bg-[var(--surface)] p-7"><p className="text-lg font-semibold">Pro</p><p className="mt-4 text-4xl font-semibold">${paidPlans.subscription.price}<span className="text-base font-normal text-[var(--muted)]">/month</span></p><p className="mt-5 leading-7 text-[var(--muted)]">8,000 rows per month, multiple public accounts and CSV download. No account-count cap. Monthly row allowance applies.</p><div className="mt-7"><FollowingViewerUpgradeButton /></div></article></div><div className="mt-5 text-center text-sm leading-6 text-[var(--muted)]"><span>Already purchased?</span> <RestoreAccess /></div></section>

      <section aria-labelledby="why-heading" className="bg-[var(--surface-strong)]"><div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"><h2 id="why-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">Why choose this Following Viewer</h2><div className="mt-10 grid gap-4 sm:grid-cols-2">{reasons.map(([title, body]) => <article key={title} className="rounded-2xl bg-[var(--surface)] p-6"><Check aria-hidden weight="bold" className="text-[var(--accent)]" /><h3 className="mt-4 text-xl font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{body}</p></article>)}</div><div className="mt-8 flex flex-wrap gap-5 text-sm font-semibold"><Link href="/" className="focus-ring text-[var(--accent)]">Instagram follower CSV tool</Link><Link href="/follower-tracker" className="focus-ring text-[var(--accent)]">Follower Tracker</Link><Link href="/#pricing" className="focus-ring text-[var(--accent)]">Pricing</Link></div></div></section>

      <section aria-labelledby="faq-heading" className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:py-24"><h2 id="faq-heading" className="text-center text-3xl font-semibold tracking-tight sm:text-4xl">Instagram Following Viewer FAQ</h2><div className="mt-10 divide-y divide-[var(--line)] border-y border-[var(--line)]">{followingViewerFaqItems.map((item) => <details key={item.question} className="group py-5"><summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-4 font-semibold"><span>{item.question}</span><span aria-hidden className="text-[var(--accent)] transition group-open:rotate-45">+</span></summary><p className="mt-3 max-w-3xl pr-8 leading-7 text-[var(--muted)]">{item.answer}</p></details>)}</div></section>

      <section className="mx-auto max-w-7xl px-4 pb-24 sm:px-6 lg:px-8"><div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] px-6 py-12 text-center shadow-[0_20px_55px_var(--shadow)] sm:px-10"><h2 className="text-3xl font-semibold tracking-tight">Ready to view a public following list?</h2><p className="mx-auto mt-3 max-w-xl leading-7 text-[var(--muted)]">CSV download · No app · No Instagram login · No password</p><div className="mt-7"><FollowingViewerFinalCta /></div></div></section>

      <footer className="border-t border-[var(--line)]"><div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 text-sm text-[var(--muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8"><p>© {new Date().getFullYear()} IG Tools</p><nav aria-label="Footer navigation" className="flex flex-wrap gap-4"><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><a href="mailto:support@igfollowerexporter.com">Support</a></nav></div></footer>
    </main>
  );
}
