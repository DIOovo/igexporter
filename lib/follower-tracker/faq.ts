import { siteUrl } from "@/lib/site";

export const followerTrackerFaqItems = [
  {
    question: "How do I track someone's Instagram followers?",
    answer:
      "Enter a public Instagram username above. The tracker records the account's current public follower count and adds it to a timeline so you can compare changes over time.",
  },
  {
    question: "Can I see who unfollowed me on Instagram?",
    answer:
      "Not yet. Unfollower history requires comparing follower lists across multiple snapshots. That feature is coming soon. The current tracker focuses on follower-count changes over time.",
  },
  {
    question: "Do I need their password or Instagram login?",
    answer:
      "No. The tracker uses publicly available profile information and never asks for an Instagram password or account login.",
  },
  {
    question: "Does the tracker work for private accounts?",
    answer:
      "The tracker currently supports public Instagram accounts only.",
  },
  {
    question: "Is the Instagram follower tracker free?",
    answer:
      "Yes. You can track one public account for free. Pro adds multiple-account tracking and CSV snapshot export.",
  },
  {
    question: "Can I track more than one Instagram account?",
    answer:
      "Yes with Pro. You can track multiple public Instagram accounts and view each account's follower-count history.",
  },
  {
    question: "Can I export the follower tracker data?",
    answer:
      "Yes. Pro users can export snapshot history to CSV, including date, follower count, following count and post count.",
  },
  {
    question: "Why don't I see unfollowers after my first check?",
    answer:
      "A single profile snapshot only records the account's current follower count. Identifying individual unfollowers requires comparing complete follower lists from different points in time. That feature is not part of the current tracker yet.",
  },
] as const;

export const followerTrackerStructuredData = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: followerTrackerFaqItems.map((faq) => ({
    "@type": "Question",
    name: faq.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: faq.answer,
    },
  })),
};

export const followerTrackerPageMeta = {
  title: "Instagram Follower Tracker — Track Any Public Account",
  description:
    "Track any public Instagram account's follower count over time. No app, no login, no password. See growth, drops and historical changes for free.",
  url: new URL("/follower-tracker", siteUrl).href,
} as const;
