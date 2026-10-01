import type { Metadata } from "next";
import Link from "next/link";

import { LegalPageShell, LegalSection } from "@/components/legal-page-shell";

export const metadata: Metadata = {
  title: "Terms of Service | IG Exporter",
  description: "Terms governing access to and use of the IG Exporter public follower export service.",
  alternates: {
    canonical: "https://igfollowerexporter.com/terms",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function TermsPage() {
  return (
    <LegalPageShell
      title="Terms of Service"
      description="These terms explain the rules for using IG Exporter and its public-data export workflow."
    >
      <LegalSection title="Acceptance of these terms">
        <p>By accessing or using IG Exporter, you confirm that you are at least 18 years old, have authority to accept these Terms for yourself or an organization you represent, and agree to these Terms of Service and the <Link href="/privacy" className="focus-ring rounded-sm font-medium text-[var(--accent)] underline underline-offset-4">Privacy Policy</Link>. If you do not agree, do not use the service.</p>
      </LegalSection>

      <LegalSection title="Service description">
        <p>IG Exporter is a web tool that checks public Instagram profile information, presents an estimated export cost, can prepare follower data returned by its data provider as a CSV file, and can compare complete public follower-list snapshots over time. The available fields, row count, and completeness depend on the public account and the provider response.</p>
      </LegalSection>

      <LegalSection title="Public data only">
        <p>The service is designed for publicly accessible information. It does not ask for your Instagram password or require you to connect an Instagram account. Private accounts cannot be exported through the current workflow.</p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <p>You may use the service for lawful purposes such as audience research, influencer marketing, and competitor analysis. You must not use it to harass people, facilitate discrimination, violate privacy or data-protection rights, send unlawful messages, evade technical controls, overload the service, or break applicable law or platform rules.</p>
      </LegalSection>

      <LegalSection title="User responsibilities">
        <p>You are responsible for the usernames you submit, your reason for processing exported information, the security of downloaded CSV files, and any later use or sharing of the data. You must obtain any permissions and provide any notices required by law.</p>
      </LegalSection>

      <LegalSection title="Plans, billing, and payment authorization">
        <p>IG Exporter currently describes two kinds of paid plans: one-time export packages and a monthly subscription. Plan names, prices, billing periods, and row allowances are shown before checkout. An export allowance is a product limit, not a SocialCrawl credit balance and not a promise that every requested row will be available.</p>
        <p>Each purchase of a Starter Export Pack or Advanced Export Pack is a separate one-time transaction that you expressly authorize at checkout for the amount displayed. These packages do not automatically renew, automatically recharge, or authorize later recurring charges.</p>
        <p>If you choose Pro Monthly, you expressly authorize the amount shown at checkout to be charged each monthly billing period. The subscription automatically renews at the end of each billing period and recurring charges continue until the subscription is cancelled.</p>
        <p>Payment processing is provided by Waffo Pancake. Full payment card information is handled by the payment processor and is not stored on IG Follower Exporter&apos;s servers.</p>
      </LegalSection>

      <LegalSection title="Refund Policy">
        <h3 className="font-semibold text-[var(--text)]">Free plan</h3>
        <p>Free usage costs $0. Because no payment is collected for free usage, there is no payment to refund.</p>

        <h3 className="pt-2 font-semibold text-[var(--text)]">One-time Export Packs</h3>
        <p>A full refund for a Starter Export Pack or Advanced Export Pack may be requested within 7 calendar days of the original purchase if the paid export allowance from that purchase has not been used.</p>
        <p>Once use of the paid export allowance from that purchase has started, the purchase is generally not refundable except where applicable law requires otherwise. Each purchase is separately authorized at checkout, has no automatic renewal, and creates no recurring charge.</p>

        <h3 className="pt-2 font-semibold text-[var(--text)]">Pro Monthly</h3>
        <p>For a first Pro Monthly subscription, a full refund may be requested within 7 calendar days of the first charge if none of the paid export allowance for that billing period has been used. This is a 0% paid allowance usage threshold.</p>
        <p>If any paid allowance for the billing period has been used, that billing period is generally not refundable except where required by law or where there is a confirmed billing error. A billing period that has started following a normal recurring renewal is generally not automatically refundable.</p>

        <h3 className="pt-2 font-semibold text-[var(--text)]">Duplicate or incorrect charges</h3>
        <p>Duplicate charges or confirmed billing errors are eligible for a full refund of the incorrect charge.</p>

        <h3 className="pt-2 font-semibold text-[var(--text)]">Statutory rights</h3>
        <p>Nothing in this policy limits refund, withdrawal, or other consumer rights that cannot lawfully be excluded.</p>

        <h3 className="pt-2 font-semibold text-[var(--text)]">How to request a refund</h3>
        <p>You can submit a refund request through the <a href="https://pancake.waffo.ai/store/igfollowerexporter-nx14gzn3" target="_blank" rel="noopener noreferrer" className="focus-ring rounded-sm font-medium text-[var(--accent)] underline underline-offset-4">Waffo Consumer Portal</a>. Enter the email used for the purchase, use the email magic link to sign in, and request a refund for an eligible payment.</p>
        <p>You can also email <a href="mailto:support@igfollowerexporter.com" className="focus-ring rounded-sm font-medium text-[var(--accent)] underline underline-offset-4">support@igfollowerexporter.com</a>. Include the purchase email, transaction or order ID if available, and the reason for the request. Do not send a card number, CVV, or other complete payment-card credentials.</p>

        <h3 className="pt-2 font-semibold text-[var(--text)]">Refund timing</h3>
        <p>We aim to acknowledge refund requests within 2 business days. Eligible approved refunds will normally be submitted for processing within 5–10 business days. The time for funds to appear on the customer&apos;s payment method may depend on the payment processor, card network, and financial institution.</p>
      </LegalSection>

      <LegalSection title="Subscription Cancellation">
        <p>Pro Monthly automatically renews monthly until cancelled. By subscribing, you expressly authorize recurring monthly billing at the amount shown at checkout. You may cancel at any time through the online <a href="https://pancake.waffo.ai/store/igfollowerexporter-nx14gzn3" target="_blank" rel="noopener noreferrer" className="focus-ring rounded-sm font-medium text-[var(--accent)] underline underline-offset-4">Waffo Consumer Portal</a>.</p>
        <p>Enter the email used for the purchase and use the Waffo Pancake email magic link to manage or cancel the subscription online. You can also email <a href="mailto:support@igfollowerexporter.com" className="focus-ring rounded-sm font-medium text-[var(--accent)] underline underline-offset-4">support@igfollowerexporter.com</a> for cancellation assistance, but email is not the only cancellation method.</p>
        <p>Cancellation prevents future renewals. The current paid billing period remains active until its scheduled end. Cancellation does not automatically create a refund; refund eligibility is determined by the Refund Policy above.</p>
      </LegalSection>

      <LegalSection title="Third-party services">
        <p>IG Exporter relies on third parties to operate, including SocialCrawl for public Instagram data, Cloudflare Turnstile for bot verification, Vercel for hosting and web analytics, and Waffo Pancake for checkout and payment processing when paid plans are offered. Your use of those services may also be governed by their own terms and policies.</p>
      </LegalSection>

      <LegalSection title="No affiliation">
        <p>IG Exporter is an independent tool. It is not affiliated with, endorsed by, sponsored by, or operated by Instagram or Meta. Instagram and Meta names and marks belong to their respective owners.</p>
      </LegalSection>

      <LegalSection title="Availability and accuracy">
        <p>The service may be interrupted, limited, or changed. Public profile data can be incomplete, delayed, unavailable, or different from information displayed elsewhere. Estimates are not guarantees: pagination, provider responses, configured limits, and time budgets can change the number of rows or credits used.</p>
      </LegalSection>

      <LegalSection title="Intellectual property">
        <p>The IG Exporter website, original branding, interface, and software are protected by applicable intellectual-property laws. These terms do not transfer ownership of the service or third-party content to you. You retain responsibility for data and materials you lawfully provide or download.</p>
      </LegalSection>

      <LegalSection title="Suspension and termination">
        <p>Access may be limited or suspended when reasonably necessary to protect the service, third parties, provider credits, or other users; to respond to legal obligations; or to address suspected misuse. You may stop using the service at any time.</p>
      </LegalSection>

      <LegalSection title="Disclaimer">
        <p>The service is provided on an “as available” basis. To the extent permitted by law, no warranty is made that every profile will be available, every export will be complete, or the data will be accurate or suitable for a particular purpose. Nothing in these terms excludes warranties or rights that cannot lawfully be excluded.</p>
      </LegalSection>

      <LegalSection title="Limitation of liability">
        <p>To the extent permitted by law, IG Exporter will not be liable for indirect, incidental, special, consequential, or punitive losses, or for loss of data, profits, opportunities, or goodwill arising from use of or inability to use the service. Liability that cannot legally be limited remains unaffected.</p>
      </LegalSection>

      <LegalSection title="Changes to these terms">
        <p>These terms may be updated as the service, providers, or legal requirements change. The revised version will be posted on this page with an updated date. Continued use after a change means you accept the revised terms to the extent permitted by law.</p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>For general support, billing questions, refunds, or cancellation help, email <a href="mailto:support@igfollowerexporter.com" className="focus-ring rounded-sm font-medium text-[var(--accent)] underline underline-offset-4">support@igfollowerexporter.com</a>. Subscriptions, orders, refund requests, invoices, and billing details can also be managed through the <a href="https://pancake.waffo.ai/store/igfollowerexporter-nx14gzn3" target="_blank" rel="noopener noreferrer" className="focus-ring rounded-sm font-medium text-[var(--accent)] underline underline-offset-4">Waffo Consumer Portal</a>.</p>
      </LegalSection>
    </LegalPageShell>
  );
}
