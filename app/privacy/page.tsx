import type { Metadata } from "next";

import { LegalPageShell, LegalSection } from "@/components/legal-page-shell";

export const metadata: Metadata = {
  title: "Privacy Policy | IG Exporter",
  description: "How IG Exporter processes profile checks, follower exports, local browser state, analytics, and bot verification data.",
  alternates: {
    canonical: "https://igfollowerexporter.com/privacy",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function PrivacyPage() {
  return (
    <LegalPageShell
      title="Privacy Policy"
      description="This policy explains the information used to provide profile checks and CSV exports, and the limited browser storage used by the current service."
    >
      <LegalSection title="Overview">
        <p>IG Exporter is designed to process public profile and follower information without requiring an Instagram login. This policy describes the current application architecture and the third-party services involved in operating it.</p>
      </LegalSection>

      <LegalSection title="Information users provide">
        <p>When you check a profile or start an export, you provide an Instagram username, @username, or profile URL. The application normalizes that input to a username. If paid plans become available, checkout details may be submitted directly to the payment provider; IG Exporter does not ask for payment-card details in its own forms.</p>
      </LegalSection>

      <LegalSection title="Export processing">
        <p>The server sends the normalized username to SocialCrawl to request available public profile or follower information. Follower requests begin only after profile review, bot verification, and an explicit export action. The server maps fields actually returned by the provider and generates the CSV during that export request.</p>
      </LegalSection>

      <LegalSection title="Data storage">
        <p>The current architecture does not intentionally maintain a persistent database of follower rows or generated CSV files. Export data is processed for the request and delivered to the browser. You are responsible for files after download.</p>
        <p>The browser may store a small item named <code>igexporter:last-profile</code> in localStorage for up to 30 minutes. It contains the last validated public profile response and estimate used to restore the interface. It does not contain follower rows, CSV content, a Turnstile token, payment secrets, or API keys. Expired or invalid entries are removed when the application reads them.</p>
      </LegalSection>

      <LegalSection title="Third-party services">
        <ul className="list-disc space-y-3 pl-5 marker:text-[var(--accent)]">
          <li><strong className="font-semibold text-[var(--text)]">SocialCrawl</strong> receives the normalized username from the server and returns available public Instagram data.</li>
          <li><strong className="font-semibold text-[var(--text)]">Cloudflare Turnstile</strong> processes a verification token and request information to help prevent automated abuse before an export.</li>
          <li><strong className="font-semibold text-[var(--text)]">Vercel</strong> hosts the application and provides Web Analytics for page views, visitors, and limited product events.</li>
          <li><strong className="font-semibold text-[var(--text)]">Waffo</strong> may process checkout and payment information when paid plans are available. Production payment availability is not guaranteed.</li>
        </ul>
        <p>These providers process information under their own terms and privacy practices. IG Exporter does not send Instagram usernames, follower lists, CSV content, API keys, payment secrets, or Turnstile tokens as analytics event properties.</p>
      </LegalSection>

      <LegalSection title="Cookies and local storage">
        <p>The current application does not use an account-login cookie. It uses the limited 30-minute localStorage profile cache described above. Hosting, security, analytics, or payment providers may use cookies or similar technologies according to their own services and configuration.</p>
      </LegalSection>

      <LegalSection title="Security">
        <p>API keys and other credentials are kept on the server, and follower exports require server-side bot verification. Reasonable safeguards are used to reduce unauthorized access or disclosure, but no internet service or storage method can be guaranteed completely secure.</p>
      </LegalSection>

      <LegalSection title="Retention">
        <p>The local profile cache is accepted for up to 30 minutes and is then treated as expired. The application does not intentionally persist follower rows or CSV files in a database. Infrastructure and service providers may retain operational, security, analytics, or transaction records according to their policies and configured retention periods.</p>
      </LegalSection>

      <LegalSection title="User choices">
        <p>You can avoid submitting a username, choose not to start an export, clear this site&apos;s localStorage through your browser, block optional browser storage, or stop using the service. Blocking required security features may prevent exports from working.</p>
      </LegalSection>

      <LegalSection title="Children">
        <p>IG Exporter is not directed to children, and the service is not intended for use by anyone who cannot lawfully agree to these terms in their location. Do not submit personal information about children through the service.</p>
      </LegalSection>

      <LegalSection title="International processing">
        <p>The service and its providers may process information in countries other than your own. Those locations may have different data-protection laws. By using the service, you understand that processing may occur where the relevant provider operates, subject to applicable legal protections.</p>
      </LegalSection>

      <LegalSection title="Changes to this policy">
        <p>This policy may be updated when the application, providers, or legal requirements change. The latest version will be posted here with a revised last-updated date.</p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>Privacy questions may be sent through any contact method published on this website. IG Exporter does not currently publish a dedicated support email.</p>
      </LegalSection>
    </LegalPageShell>
  );
}
