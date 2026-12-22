import { BUNDLE_PRO_PLAN, paidPlans, TRACKING_PAID_PLAN_KEYS, trackingPlans } from "@/lib/pricing";
import { siteUrl } from "@/lib/site";

export const unfollowerTrackerMeta = {
  title: "Instagram Unfollower Tracker — See Who Unfollowed You",
  description: "Free Instagram unfollower tracker: compare public follower snapshots to see who stopped following. No login, no password.",
  url: new URL("/unfollower-tracker", siteUrl).href,
} as const;

export const unfollowerTrackerFaqItems = [
  {
    question: "Who unfollowed me on Instagram?",
    answer: "An unfollower can only be identified by comparing two complete follower snapshots. Your first check creates the baseline; a later complete snapshot can show which stable account identities are no longer present. Tracking cannot reconstruct unfollows from before the baseline was created.",
  },
  {
    question: "Is there a free way to see who unfollowed me?",
    answer: "Tracking Free records follower-count history and net changes, but it does not create identity-level follower snapshots. A paid Tracking plan is required for a real unfollower comparison, which still requires two complete snapshots. We never turn a follower-count change into a made-up unfollower list.",
  },
  {
    question: "How often can I check for unfollowers?",
    answer: "A new follower-list refresh is available after 24 hours. Weekly checks are a practical cadence: check again each week to compare complete follower snapshots without promising real-time monitoring.",
  },
  {
    question: "Do I need to log in or connect my Instagram account?",
    answer: "No Instagram login or password is required for supported public profiles. The tool reads public follower-list data without connecting to your Instagram account.",
  },
  {
    question: "Can I track a private account?",
    answer: "No. Private account follower lists are not publicly available, so the tool stops after the profile check and does not start a follower-list traversal.",
  },
  {
    question: "Do I need to upload an Instagram ZIP?",
    answer: "No. Enter a supported public Instagram username and the tool creates follower snapshots directly. There is no ZIP export or manual file comparison step.",
  },
  {
    question: "Can I export the unfollower list to CSV?",
    answer: "Yes with a paid Tracking plan. When two complete snapshots produce a real identity-level difference, the available unfollower result can be downloaded as CSV. Incomplete or failed snapshots never produce an unfollower CSV.",
  },
  {
    question: "Why can't you show an unfollower list for some profiles?",
    answer: "Instagram may limit follower-list visibility for some profiles. If we cannot verify two complete follower snapshots, we do not generate an unfollower list because missing data could otherwise be mistaken for unfollows.",
  },
] as const;

export function getUnfollowerTrackerFaqItems(freeTrackingEnabled: boolean) {
  return unfollowerTrackerFaqItems.filter(
    (item) => freeTrackingEnabled || item.question !== "Is there a free way to see who unfollowed me?",
  );
}

const paidOffers = TRACKING_PAID_PLAN_KEYS.map((key) => {
  const plan = trackingPlans[key];
  return {
    "@type": "Offer",
    name: plan.name,
    price: String(plan.price),
    priceCurrency: "USD",
    description: plan.capacityLabel,
  };
});

const proMembership = paidPlans[BUNDLE_PRO_PLAN];
const proMembershipOffer = {
  "@type": "Offer",
  name: proMembership.name,
  price: String(proMembership.price),
  priceCurrency: "USD",
  description: `${proMembership.priceLabel} for identity-level follower tracking.`,
  url: new URL(`/pricing#export-pack-${BUNDLE_PRO_PLAN}`, siteUrl).href,
};

export const unfollowerTrackerStructuredData = [
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Instagram Unfollower Tracker",
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Web",
    url: unfollowerTrackerMeta.url,
    description: unfollowerTrackerMeta.description,
    offers: paidOffers,
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: unfollowerTrackerFaqItems.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  },
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteUrl.href },
      { "@type": "ListItem", position: 2, name: "Instagram Unfollower Tracker", item: unfollowerTrackerMeta.url },
    ],
  },
] as const;

export function getUnfollowerTrackerStructuredData(freeTrackingEnabled: boolean, bundleEnabled = false) {
  return unfollowerTrackerStructuredData.map((entry) => {
    if (entry["@type"] === "SoftwareApplication" && bundleEnabled) {
      return { ...entry, offers: [proMembershipOffer] };
    }
    if (entry["@type"] === "FAQPage") {
      return {
        ...entry,
        mainEntity: getUnfollowerTrackerFaqItems(freeTrackingEnabled).map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      };
    }
    return entry;
  });
}
