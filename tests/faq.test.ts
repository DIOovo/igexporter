import { describe, expect, it } from "vitest";

import { faqItems, featuredFaqItems } from "@/lib/faq";
import { homepageStructuredData, serializeJsonLd } from "@/lib/structured-data";

const requiredQuestions = [
  "Do I need to download this IG Follower Export Tool?",
  "Do you have an IG Follower Export Chrome extension?",
  "Can I use this IG Follower Export Tool on my phone?",
  "Can I export followers from a private Instagram account?",
  "Is it safe to use this IG Follower Export Tool?",
  "Is this IG Follower Export Tool free?",
] as const;

describe("homepage FAQ", () => {
  it("keeps every required search-intent question in the featured group", () => {
    expect(featuredFaqItems.map((item) => item.question)).toEqual(requiredQuestions);
    expect(new Set(faqItems.map((item) => item.question)).size).toBe(faqItems.length);
  });

  it("keeps the six featured questions and answers between 400 and 650 English words", () => {
    const wordCount = featuredFaqItems
      .flatMap((item) => `${item.question} ${item.answer}`.match(/[A-Za-z0-9%]+(?:['’-][A-Za-z0-9%]+)*/g) ?? [])
      .length;

    expect(wordCount).toBeGreaterThanOrEqual(400);
    expect(wordCount).toBeLessThanOrEqual(650);
  });

  it("builds one FAQPage graph from the same visible FAQ data", () => {
    const faqGraphs = homepageStructuredData["@graph"].filter((item) => item["@type"] === "FAQPage");
    const webApplicationGraphs = homepageStructuredData["@graph"].filter((item) => item["@type"] === "WebApplication");

    expect(faqGraphs).toHaveLength(1);
    expect(webApplicationGraphs).toHaveLength(1);
    expect(faqGraphs[0]).toMatchObject({
      mainEntity: faqItems.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    });
  });

  it("escapes HTML-opening characters when serializing JSON-LD", () => {
    expect(serializeJsonLd({ value: "</script>" })).toBe('{"value":"\\u003c/script>"}');
  });
});
