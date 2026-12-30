import Link from "next/link";
import type { ReactNode } from "react";

import exportMotion from "@/components/export-motion.module.css";
import { SiteFooter } from "@/components/site-footer";
import { SiteLogo } from "@/components/site-logo";

interface LegalPageShellProps {
  children: ReactNode;
  description: string;
  title: string;
}

export function LegalPageShell({ children, description, title }: LegalPageShellProps) {
  return (
    <main className="legal-page">
      <header className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <SiteLogo />
        <Link
          href="/"
          className="focus-ring rounded-sm text-sm font-medium text-[var(--muted)] underline-offset-4 transition hover:text-[var(--text)] hover:underline"
        >
          Back to tool
        </Link>
      </header>

      <article className="mx-auto max-w-[72ch] px-4 pb-20 pt-12 sm:px-6 sm:pb-28 sm:pt-16">
        <header className="border-b border-[var(--line)] pb-10">
          <h1 className={`${exportMotion.pageTitle} text-4xl sm:text-5xl`}>
            {title}
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-[var(--muted)] sm:text-lg">
            {description}
          </p>
          <p className="mt-5 text-sm text-[var(--muted)]">Last Updated: September 7, 2026</p>
        </header>

        <div className="legal-copy mt-12 space-y-12">{children}</div>
      </article>

      <SiteFooter />
    </main>
  );
}

interface LegalSectionProps {
  children: ReactNode;
  title: string;
}

export function LegalSection({ children, title }: LegalSectionProps) {
  return (
    <section>
      <h2 className="text-2xl font-semibold tracking-[-0.025em]">{title}</h2>
      <div className="mt-4 space-y-4 text-base leading-8 text-[var(--muted)]">{children}</div>
    </section>
  );
}
