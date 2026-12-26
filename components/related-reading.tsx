import Link from "next/link";

import { guidePath, publicFollowersGuideSlug } from "@/lib/blog";

const recent = "how-to-see-who-someone-recently-followed-on-instagram";
const order = "instagram-following-list-order";
const fullList = "how-to-see-who-someone-follows-on-instagram";

const reading = {
  "/following-viewer": [
    { slug: recent, label: "How to check who someone recently followed on Instagram" },
    { slug: order, label: "Why the Instagram following list isn’t in date order" },
  ],
  "/follower-viewer": [
    { slug: publicFollowersGuideSlug, label: "How to see someone’s followers on Instagram" },
    { slug: fullList, label: "See who someone follows, alongside who follows them" },
  ],
  "/follower-tracker": [
    { slug: order, label: "What the order of an Instagram following list can tell you" },
  ],
  "/unfollower-tracker": [
    { slug: recent, label: "How to compare changes in a public Instagram following list" },
  ],
} as const;

export function RelatedReading({ page }: { page: keyof typeof reading }) {
  return (
    <section aria-labelledby="related-reading-heading" className="mx-auto max-w-[1200px] px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8 lg:pb-20">
      <div className="mx-auto max-w-4xl">
        <h2 id="related-reading-heading" className="text-2xl font-semibold tracking-tight">Related reading</h2>
        <ul className="mt-4 grid gap-3 text-sm">
          {reading[page].map(({ slug, label }) => (
            <li key={slug}>
              <Link href={guidePath(slug)} className="focus-ring rounded-sm font-semibold text-[var(--accent)] underline underline-offset-4">{label}</Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
