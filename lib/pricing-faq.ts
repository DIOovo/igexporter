import { BUNDLE_PRO_PLAN, BUNDLE_TRACKING_CAPACITY, paidPlans } from "@/lib/pricing";

export const pricingFaqItems = [
  {
    question: "What's the difference between Export and Tracking?",
    answer: "Export gives you a follower list and CSV for a one-time research task. Tracking monitors supported public profiles over time. Tracking Free records follower-count history and net changes, while paid Tracking plans add identity-level unfollower comparison and CSV results.",
  },
  {
    question: "Is there a free plan?",
    answer: "Yes. Export includes 20 Export Credits (up to 200 follower rows) at no cost. Tracking Free includes follower-count history and net follower changes, but it does not include identity-level unfollower lists or identity CSV files.",
  },
  {
    question: "How is Tracking capacity calculated?",
    answer: "One Tracking plan covers both Follower Tracker and Unfollower Tracker. Your Tracking Credits are shared across both tools and equal the sum of the current follower counts for your unique active tracked profiles (1 Credit per 10 followers). Rechecking the same profile, or using it in both tools, does not occupy the capacity a second time. Tracking Credits are released when you stop tracking a profile.",
  },
  {
    question: "How often can I check a profile?",
    answer: "Paid identity-level checks use complete follower snapshots and have a minimum manual refresh interval of 24 hours. Weekly comparisons are a practical cadence, but checks are not automatically scheduled.",
  },
  {
    question: "Why are very large profiles limited?",
    answer: "Identity-level tracking requires a complete follower snapshot, so time and data cost grow with profile size. The current per-profile safety capability is 10,000 followers, and Instagram may still limit follower-list availability for some supported public profiles.",
  },
  {
    question: "Can I export CSV files?",
    answer: "Yes. Export plans create follower-list CSV files. Paid Tracking plans can create CSV files for available identity-level unfollower results. Export Credits and Tracking Credits are separate entitlements and cannot be exchanged.",
  },
  {
    question: "Do capacities roll over?",
    answer: "Tracking Credits are not a monthly pool of consumable rows, so rollover does not apply. They represent the combined follower count of active tracked profiles and are released when you stop tracking. Export Credits follow the terms shown on their plan cards.",
  },
  {
    question: "Do I need my Instagram password?",
    answer: "No. IG Follower Exporter does not require an Instagram login or password for supported public profiles. Purchase recovery uses your verified payment email separately from Instagram.",
  },
] as const;

export const pricingFaqStructuredData = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: pricingFaqItems.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: { "@type": "Answer", text: item.answer },
  })),
};

export function getPricingFaqItems(freeExportEnabled: boolean, freeTrackingEnabled: boolean = true, weeklyTrackingEnabled = false, bundleEnabled = false) {
  const bothOff = !freeExportEnabled && !freeTrackingEnabled;
  const items = bundleEnabled ? [{
    question: "What does Pro Membership include?",
    answer: `For ${paidPlans[BUNDLE_PRO_PLAN].priceLabel}, Pro Membership includes ${paidPlans[BUNDLE_PRO_PLAN].rows.toLocaleString("en-US")} export rows per month and identity-level tracking for up to ${BUNDLE_TRACKING_CAPACITY.toLocaleString("en-US")} followers across active profiles. One-time export packs are also available.`,
  }, ...pricingFaqItems] : pricingFaqItems;
  return items
    .filter((item) => !(bothOff && item.question === "Is there a free plan?"))
    .map((item) => {
      if (weeklyTrackingEnabled && item.question === "How often can I check a profile?") {
        return { ...item, answer: "Paid identity-level checks use complete follower snapshots. Manual refreshes are available at least 24 hours apart. With an active paid Tracking plan, you can turn on weekly checks for one supported public profile and receive an email when two complete snapshots show an unfollow." };
      }
      if (item.question === "What's the difference between Export and Tracking?") {
        return freeTrackingEnabled
          ? item
          : { ...item, answer: "Export gives you a follower list and CSV for a one-time research task. Tracking monitors supported public profiles over time with paid plans for identity-level unfollower comparison and CSV results." };
      }
      if (item.question === "Is there a free plan?") {
        if (!freeExportEnabled) {
          return { ...item, answer: "Tracking Free includes follower-count history and net follower changes. New Export access requires a paid plan. Existing Export Credits remain available until used or expired." };
        }
        if (!freeTrackingEnabled) {
          return { ...item, answer: "Export includes 20 Export Credits (up to 200 follower rows) at no cost. New Tracking access requires a paid plan. Existing free Tracking users can view their follower-count history but cannot create new snapshots." };
        }
      }
      return item;
    });
}

export function getPricingFaqStructuredData(freeExportEnabled: boolean, freeTrackingEnabled: boolean = true, weeklyTrackingEnabled = false, bundleEnabled = false) {
  return { ...pricingFaqStructuredData, mainEntity: getPricingFaqItems(freeExportEnabled, freeTrackingEnabled, weeklyTrackingEnabled, bundleEnabled).map((item) => ({
    "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer },
  })) };
}
