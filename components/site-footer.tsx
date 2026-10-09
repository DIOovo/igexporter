import Link from "next/link";

const footerLinks = [
  { href: "/pricing", label: "Pricing" },
  { href: "/follower-tracker", label: "Follower Tracker" },
  { href: "/unfollower-tracker", label: "Unfollower Tracker" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
] as const;

const supportEmail = "support@igfollowerexporter.com";
const consumerPortalUrl = "https://pancake.waffo.ai/consumer/portal/login";

export function SiteFooter() {
  return (
    <footer className="mx-auto flex max-w-7xl flex-col gap-4 border-t border-[var(--line)] px-4 py-8 text-sm text-[var(--muted)] sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
      <div className="flex flex-col gap-1 lg:flex-row lg:shrink-0 lg:items-center lg:gap-4">
        <p className="font-medium text-[var(--text)]">IG Exporter</p>
        <p>Public data only. No login required.</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <a
          href="https://findly.tools/igfollowerexporter?utm_source=igfollowerexporter"
          target="_blank"
          rel="noopener noreferrer"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="https://findly.tools/badges/findly-tools-badge-light.svg"
            alt="Featured on Findly.tools"
            width="175"
            height="55"
            loading="lazy"
            decoding="async"
          />
        </a>
        <a href="https://www.toolpilot.ai/" target="_blank" rel="noopener noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/toolpilotbadge.png"
            alt="Featured on ToolPilot"
            width={175}
            height={39}
            loading="lazy"
            decoding="async"
          />
        </a>
        <a
          href="https://wired.business"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-md bg-neutral-900 p-2"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="https://wired.business/badge0-white.svg"
            alt="Featured on Wired Business"
            width={200}
            height={54}
            loading="lazy"
            decoding="async"
          />
        </a>
        <a href="https://submitaitools.org" target="_blank" rel="noopener noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="https://submitaitools.org/static_submitaitools/images/submitaitools.png"
            alt="Submit AI Tools"
            width={200}
            height={60}
            style={{ borderRadius: "10px" }}
            loading="lazy"
            decoding="async"
          />
        </a>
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
