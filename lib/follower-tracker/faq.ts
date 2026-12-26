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
      "Yes, with the separate Instagram Unfollower Tracker. It compares two complete follower-list snapshots to identify stable account identities that disappeared. This Follower Tracker continues to focus on follower-count changes over time.",
  },
  {
    question: "Do I need their password or Instagram login?",
    answer:
      "No. The tracker uses publicly available profile information and never asks for an Instagram password or account login.",
  },
  {
    question: "Do I need a Chrome extension or app to track Instagram followers?",
    answer:
      "No. The Follower Tracker runs in your browser and checks public follower counts. You do not need to install anything or sign in to Instagram.",
  },
  {
    question: "Does the tracker work for private accounts?",
    answer:
      "The tracker currently supports public Instagram accounts only.",
  },
  {
    question: "Is the Instagram follower tracker free?",
    answer:
      "Yes. You can track one public account for free. Paid Tracking plans add multiple-account tracking and CSV snapshot export.",
  },
  {
    question: "Can I track more than one Instagram account?",
    answer:
      "Yes with a paid Tracking plan. You can track multiple public Instagram accounts and view each account's follower-count history.",
  },
  {
    question: "Can I export the follower tracker data?",
    answer:
      "Yes. Paid Tracking users can export snapshot history to CSV, including date, follower count, following count and post count.",
  },
  {
    question: "Why don't I see unfollowers after my first check?",
    answer:
      "A single profile snapshot only records the account's current follower count. Identifying individual unfollowers requires the separate Unfollower Tracker and two complete follower-list snapshots from different points in time.",
  },
] as const;

export function getFollowerTrackerFaqItems(freeTrackingEnabled: boolean) {
  return followerTrackerFaqItems
    .filter((item) => freeTrackingEnabled || item.question !== "Is the Instagram follower tracker free?")
    .map((item) => {
      if (item.question === "Is the Instagram follower tracker free?") {
        return freeTrackingEnabled
          ? item
          : { ...item, answer: "A paid Tracking plan is required to start new tracking. Existing free Tracking users can view their follower-count history but cannot create new snapshots. Paid plans include multiple-account tracking and CSV snapshot export." };
      }
      return item;
    });
}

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

export function getFollowerTrackerStructuredData(freeTrackingEnabled: boolean) {
  return {
    ...followerTrackerStructuredData,
    mainEntity: getFollowerTrackerFaqItems(freeTrackingEnabled).map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: { "@type": "Answer", text: faq.answer },
    })),
  };
}

export const followerTrackerPageMeta = {
  title: "Instagram Follower Tracker — Track Any Public Account",
  description:
    "Track any public Instagram account's follower count over time. No app, no login, no password. See growth, drops and historical changes for free.",
  url: new URL("/follower-tracker", siteUrl).href,
} as const;

export function getFollowerTrackerDescription(freeTrackingEnabled: boolean) {
  return freeTrackingEnabled
    ? followerTrackerPageMeta.description
    : followerTrackerPageMeta.description.replace(" for free.", ".");
}
