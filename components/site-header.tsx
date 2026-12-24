"use client";

import { ArrowRight, List, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";

import exportMotion from "@/components/export-motion.module.css";
import { SiteLogo } from "@/components/site-logo";
import { useFreeExportEnabled } from "@/components/free-export-provider";

const navLinks = [
  { href: "/follower-tracker", label: "Follower Tracker" },
  { href: "/unfollower-tracker", label: "Unfollower Tracker" },
  { href: "/following-viewer", label: "Following Viewer" },
  { href: "/follower-viewer", label: "Follower Viewer" },
  { href: "/pricing", label: "Pricing" },
  { href: "/#faq", label: "FAQ" },
] as const;

const freeEntryHref = "/#instagram-handle";

export function SiteHeader({ appearance }: { appearance?: "export-home" } = {}) {
  const isExportHome = appearance === "export-home";
  const freeExportEnabled = useFreeExportEnabled();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen]);

  return (
    <header className={`sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--background)] ${isExportHome ? exportMotion.homeHeader : ""}`}>
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <SiteLogo variant={isExportHome ? "export-home" : "wordmark"} />
        <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:flex">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="focus-ring rounded-lg px-3 py-2 text-sm font-medium text-[var(--muted)] transition hover:bg-[var(--surface-strong)] hover:text-[var(--text)]"
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link
            href={freeExportEnabled ? freeEntryHref : "/pricing"}
            className="focus-ring hidden h-10 items-center justify-center whitespace-nowrap rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] lg:inline-flex dark:text-[#101512]"
          >
            {freeExportEnabled ? "Try it free" : "View Pricing"}
            {isExportHome && <ArrowRight aria-hidden size={16} />}
          </Link>
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="site-mobile-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((open) => !open)}
            className="focus-ring inline-flex size-10 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] transition hover:bg-[var(--surface-strong)] lg:hidden"
          >
            {menuOpen
              ? <X aria-hidden size={20} weight="bold" />
              : <List aria-hidden size={20} weight="bold" />}
          </button>
        </div>
      </div>
      {menuOpen && (
        <div id="site-mobile-menu" className="border-t border-[var(--line)] bg-[var(--background)] lg:hidden">
          <nav aria-label="Mobile navigation" className="mx-auto flex max-w-[1200px] flex-col gap-1 px-4 py-4 sm:px-6">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMenuOpen(false)}
                className="focus-ring rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--muted)] transition hover:bg-[var(--surface-strong)] hover:text-[var(--text)]"
              >
                {link.label}
              </Link>
            ))}
            <Link
              href={freeExportEnabled ? freeEntryHref : "/pricing"}
              onClick={() => setMenuOpen(false)}
              className="focus-ring mt-2 inline-flex h-11 items-center justify-center whitespace-nowrap rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]"
            >
              {freeExportEnabled ? "Try it free" : "View Pricing"}
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
}
