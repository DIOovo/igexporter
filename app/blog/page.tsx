import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";

import exportMotion from "@/components/export-motion.module.css";
import { blogGuides, guidePath } from "@/lib/blog";
import { siteName } from "@/lib/site";

const title = "Instagram Following Guides";
const description = "Practical guides to viewing a public Instagram following list, understanding its order, and comparing two dated checks.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/blog" },
  openGraph: { type: "website", url: "/blog", siteName, title, description },
  twitter: { card: "summary", title, description },
};

export default function BlogIndex() {
  return (
    <section className="mx-auto max-w-4xl px-5 py-14 sm:px-8 sm:py-20">
      <h1 className={`${exportMotion.pageTitle} max-w-2xl text-4xl sm:text-5xl`}>{title}</h1>
      <p className="mt-4 max-w-2xl text-base leading-7 text-[var(--muted)] sm:text-lg">{description}</p>

      <ul className="mt-9 grid gap-4">
        {blogGuides.map((guide) => (
          <li key={guide.slug}>
            <article className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-7">
              <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                <Link href={guidePath(guide.slug)} className="focus-ring rounded-sm underline-offset-4 hover:text-[var(--accent-strong)] hover:underline">
                  {guide.title} <ArrowRight aria-hidden className="ml-1 inline size-4" />
                </Link>
              </h2>
              <p className="mt-2 leading-7 text-[var(--muted)]">{guide.description}</p>
            </article>
          </li>
        ))}
      </ul>

      <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-[var(--accent-strong)]">
        <Link href="/" className="focus-ring rounded-sm underline underline-offset-4">IG Follower Export Tool</Link>
        <Link href="/following-viewer" className="focus-ring rounded-sm underline underline-offset-4">Instagram Following Viewer</Link>
      </div>
    </section>
  );
}
