import Link from "next/link";

const footerLinks = [
  { href: "/pricing", label: "Pricing" },
  { href: "/follower-tracker", label: "Follower Tracker" },
  { href: "/unfollower-tracker", label: "Unfollower Tracker" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
] as const;

const supportEmail = "support@igfollowerexporter.com";
const consumerPortalUrl = "https://pancake.waffo.ai/store/igfollowerexporter-nx14gzn3";

export function SiteFooter() {
  return (
    <footer className="mx-auto flex max-w-7xl flex-col gap-4 border-t border-[var(--line)] px-4 py-8 text-sm text-[var(--muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
        <p className="font-medium text-[var(--text)]">IG Exporter</p>
        <p>Public data only. No login required.</p>
      </div>
      <nav aria-label="Legal and support">
        <ul className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {footerLinks.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className="focus-ring rounded-sm underline-offset-4 transition hover:text-[var(--text)] hover:underline"
              >
                {link.label}
              </Link>
            </li>
          ))}
          <li>
            <a
              href={`mailto:${supportEmail}`}
              className="focus-ring rounded-sm underline-offset-4 transition hover:text-[var(--text)] hover:underline"
            >
              Support: {supportEmail}
            </a>
          </li>
          <li>
            <a
              href={consumerPortalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring rounded-sm underline-offset-4 transition hover:text-[var(--text)] hover:underline"
            >
              Manage Billing
            </a>
          </li>
        </ul>
      </nav>
    </footer>
  );
}
