import type { Metadata } from "next";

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
        <p>By accessing or using IG Exporter, you agree to these Terms of Service. If you do not agree, do not use the service.</p>
      </LegalSection>

      <LegalSection title="Service description">
        <p>IG Exporter is a web tool that checks public Instagram profile information, presents an estimated export cost, and can prepare follower data returned by its data provider as a CSV file. The available fields, row count, and completeness depend on the public account and the provider response.</p>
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

      <LegalSection title="Third-party services">
        <p>IG Exporter relies on third parties to operate, including SocialCrawl for public Instagram data, Cloudflare Turnstile for bot verification, and Vercel for hosting and web analytics. When paid plans are available, Waffo may provide checkout and payment processing. Your use of those services may also be governed by their own terms and policies.</p>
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
        <p>Questions about these terms may be sent through any contact method published on this website. IG Exporter does not currently publish a dedicated support email.</p>
      </LegalSection>
    </LegalPageShell>
  );
}
