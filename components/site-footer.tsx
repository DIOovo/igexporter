import Link from "next/link";

const productLinks = [
  { href: "/pricing", label: "Pricing" },
  { href: "/follower-tracker", label: "Follower Tracker" },
  { href: "/unfollower-tracker", label: "Unfollower Tracker" },
  { href: "/following-viewer", label: "Following Viewer" },
] as const;

const legalLinks = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
] as const;

const supportEmail = "support@igfollowerexporter.com";
const consumerPortalUrl = "https://pancake.waffo.ai/consumer/portal/login";

export function SiteFooter() {
  return (
    <footer className="border-t border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--muted)]">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-12 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between sm:gap-10">
          <div>
            <p className="font-semibold text-[var(--text)]">IG Exporter</p>
            <p className="mt-1.5">Public data only. No login required.</p>
          </div>
          <nav aria-label="Product">
            <ul className="flex flex-wrap items-center gap-x-6 gap-y-2">
              {productLinks.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="focus-ring rounded-sm underline-offset-4 transition hover:text-[var(--text)] hover:underline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="border-t border-[var(--line)] pt-6">
          <nav aria-label="Legal and support">
            <ul className="flex flex-wrap items-center gap-x-6 gap-y-2">
              {legalLinks.map((link) => (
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
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-4 border-t border-[var(--line)] pt-6">
          <a
            href="https://findly.tools/igfollowerexporter?utm_source=igfollowerexporter"
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-14 items-center"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="https://findly.tools/badges/findly-tools-badge-light.svg"
              alt="Featured on Findly.tools"
              width="175"
              height="55"
              loading="lazy"
              decoding="async"
              className="h-10 w-auto"
            />
          </a>
          <a href="https://www.toolpilot.ai/" target="_blank" rel="noopener noreferrer" className="flex h-14 items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/toolpilotbadge.png"
              alt="Featured on ToolPilot"
              width={175}
              height={39}
              loading="lazy"
              decoding="async"
              className="h-10 w-auto"
            />
          </a>
          <a
            href="https://wired.business"
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-14 items-center rounded-md bg-neutral-900 p-2"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="https://wired.business/badge0-white.svg"
              alt="Featured on Wired Business"
              width={200}
              height={54}
              loading="lazy"
              decoding="async"
              className="h-10 w-auto"
            />
          </a>
          <a href="https://submitaitools.org" target="_blank" rel="noopener noreferrer" className="flex h-14 items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="https://submitaitools.org/static_submitaitools/images/submitaitools.png"
              alt="Submit AI Tools"
              width={200}
              height={60}
              style={{ borderRadius: "10px" }}
              loading="lazy"
              decoding="async"
              className="h-10 w-auto"
            />
          </a>
        </div>
      </div>
    </footer>
  );
}
