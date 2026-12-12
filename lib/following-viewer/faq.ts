import { siteUrl } from "@/lib/site";

export const followingViewerMeta = {
  title: "Instagram Follower Viewer Guide & Following List",
  description: "See any public Instagram account's following list. To view someone's followers, use our follower export tool. No login. Free to start.",
  url: new URL("/following-viewer", siteUrl).href,
};

export const followingViewerFaqItems = [
  { question: "Can I see someone's followers and following list?", answer: "For supported public accounts, this page shows the following list. To see who follows the account, use the instagram follower viewer on our export page. No Instagram login or password is required." },
  { question: "How do I check someone's following list?", answer: "Enter a public Instagram username, check the profile details, then open the following list. Everything runs in your browser with no Instagram login and nothing to install." },
  { question: "Can I view someone's following without logging into Instagram?", answer: "Yes. This tool reads publicly available account information and does not require your Instagram login or password." },
  { question: "How do I download an Instagram following list to CSV?", answer: "Pro users can download the following rows available to them as CSV, including username, full name, verification status and profile URL." },
  { question: "Is the Instagram following viewer free?", answer: "Yes. New users start with 20 Export Credits (up to 200 following rows) for free. Additional access depends on your remaining Export Credits or a paid plan." },
  { question: "Do you need my password or the account's password?", answer: "No. We never ask for an Instagram password. The tool only works with publicly available data." },
  { question: "Does it work on private Instagram accounts?", answer: "No. Private account following lists are not publicly available, so this tool only supports public accounts." },
  { question: "How many Instagram accounts can I check?", answer: "You can check public accounts within your available Export Credits. Pro does not impose an account-count limit, but the monthly Export Credits allowance still applies." },
] as const;

export const followingViewerStructuredData = [
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Instagram Following Viewer",
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Web",
    description: followingViewerMeta.description,
    url: followingViewerMeta.url,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: followingViewerFaqItems.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  },
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
      { "@type": "ListItem", position: 2, name: "Instagram Following Viewer", item: followingViewerMeta.url },
    ],
  },
];

export function getFollowingViewerFaqItems(enabled: boolean) {
  return followingViewerFaqItems.filter((item) => enabled || item.question !== "Is the Instagram following viewer free?");
}

export function getFollowingViewerStructuredData(enabled: boolean) {
  return followingViewerStructuredData.map((entry) => {
    if (entry["@type"] === "FAQPage") return { ...entry, mainEntity: getFollowingViewerFaqItems(enabled).map((item) => ({
      "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer },
    })) };
    if (!enabled && entry["@type"] === "SoftwareApplication") {
      return { ...entry, offers: undefined, description: followingViewerMeta.description.replace(" Free to start.", "") };
    }
    return entry;
  });
}
