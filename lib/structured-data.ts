import { faqItems, getExportFaqItems } from "@/lib/faq";
import { siteDescription, siteUrl } from "@/lib/site";

export const homepageStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebApplication",
      name: "IG Follower Export Tool",
      url: siteUrl.href,
      description: siteDescription,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript for profile checks and exports",
    },
    {
      "@type": "FAQPage",
      mainEntity: faqItems.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: faq.answer,
        },
      })),
    },
  ],
};

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

export function getHomepageStructuredData(enabled: boolean, bundleEnabled = false) {
  return { ...homepageStructuredData, "@graph": homepageStructuredData["@graph"].map((entry) =>
    entry["@type"] === "FAQPage" ? { ...entry, mainEntity: getExportFaqItems(enabled, bundleEnabled).map((faq) => ({
      "@type": "Question", name: faq.question, acceptedAnswer: { "@type": "Answer", text: faq.answer },
    })) } : entry) };
}
