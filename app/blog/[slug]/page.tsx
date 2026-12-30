import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import exportMotion from "@/components/export-motion.module.css";
import { blogGuides, defaultRelatedTools, guidePath } from "@/lib/blog";
import { siteName, siteUrl } from "@/lib/site";
import { serializeJsonLd } from "@/lib/structured-data";

interface GuidePageProps {
  params: Promise<{ slug: string }>;
}

const textLink = "focus-ring rounded-sm font-medium text-[var(--accent-strong)] underline underline-offset-4";

export function generateStaticParams() {
  return blogGuides.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: GuidePageProps): Promise<Metadata> {
  const { slug } = await params;
  const guide = blogGuides.find((item) => item.slug === slug);
  if (!guide) notFound();

  const { title, description } = guide;
  const path = guidePath(slug);
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "article", url: path, siteName, title, description },
    twitter: { card: "summary", title, description },
  };
}

export default async function GuidePage({ params }: GuidePageProps) {
  const { slug } = await params;
  const guide = blogGuides.find((item) => item.slug === slug);
  if (!guide) notFound();

  const path = guidePath(slug);
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        headline: guide.title,
        description: guide.description,
        mainEntityOfPage: new URL(path, siteUrl).href,
        author: { "@type": "Organization", name: siteName, url: siteUrl.href },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: siteUrl.href },
          { "@type": "ListItem", position: 2, name: "Blog", item: new URL("/blog", siteUrl).href },
          { "@type": "ListItem", position: 3, name: guide.title, item: new URL(path, siteUrl).href },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: guide.faq.map(({ question, answer }) => ({
          "@type": "Question",
          name: question,
          acceptedAnswer: { "@type": "Answer", text: answer },
        })),
      },
    ],
  };

  return (
    <article className="mx-auto max-w-[74ch] px-5 py-10 sm:px-8 sm:py-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }} />
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-[var(--muted)]">
        <Link href="/" className={textLink}>Home</Link><span aria-hidden>/</span><Link href="/blog" className={textLink}>Blog</Link>
      </nav>

      <header className="mt-5 border-b border-[var(--line)] pb-8">
        <h1 className={`${exportMotion.pageTitle} text-4xl sm:text-5xl`}>{guide.title}</h1>
        <p className="mt-5 text-lg leading-8 text-[var(--muted)]">{guide.intro}</p>
      </header>

      <section aria-labelledby="guide-steps" className="mt-9">
        <h2 id="guide-steps" className="text-2xl font-semibold tracking-tight sm:text-3xl">{guide.stepsHeading}</h2>
        <ol className="mt-5 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-5 sm:px-6">
          {guide.steps.map(({ title, body }, index) => (
            <li key={title} className="py-4">
              <h3 className="text-lg font-semibold">Step {index + 1}. {title}</h3>
              <p className="mt-1 leading-7 text-[var(--muted)]">{body}</p>
            </li>
          ))}
        </ol>
      </section>

      {guide.sections.map(({ title, body, source }) => (
        <section key={title} className="mt-9">
          <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
          <p className="mt-3 leading-7 text-[var(--muted)]">{body}</p>
          {source && <p className="mt-2 text-sm"><a href={source.href} className={textLink}>{source.label}</a></p>}
        </section>
      ))}

      {guide.unfollowerLink && (
        <p className="mt-6 leading-7 text-[var(--muted)]">
          {guide.unfollowerLink.intro}{" "}
          <Link className={textLink} href="/unfollower-tracker">{guide.unfollowerLink.label}</Link>.
        </p>
      )}
      {slug === "how-to-see-who-someone-recently-followed-on-instagram" && (
        <p className="mt-3 leading-7 text-[var(--muted)]">
          If you saved two lists, <Link className={textLink} href="/following-viewer#following-list-comparison">compare the earlier and later following lists</Link> to see which usernames appeared or disappeared between checks.
        </p>
      )}

      <section aria-labelledby="guide-faq" className="mt-10">
        <h2 id="guide-faq" className="text-2xl font-semibold tracking-tight">Frequently asked questions</h2>
        <div className="mt-4 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-5 sm:px-6">
          {guide.faq.map(({ question, answer }) => (
            <div key={question} className="py-4">
              <h3 className="font-semibold">{question}</h3>
              <p className="mt-2 leading-7 text-[var(--muted)]">{answer}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="guide-tools" className="mt-10 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 id="guide-tools" className="text-2xl font-semibold tracking-tight">Check a public account</h2>
        <Link href={guide.tool.href} className="focus-ring mt-4 inline-flex min-h-11 max-w-full items-center rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white dark:text-[#101512]">
          {guide.tool.label}
        </Link>
        <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm">
          {(guide.relatedTools ?? defaultRelatedTools).map(({ href, label }) => (
            <li key={href}><Link className={textLink} href={href}>{label}</Link></li>
          ))}
        </ul>
      </section>
    </article>
  );
}
