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

  it("includes purchase identity and missing-credit support guidance", () => {
    const purchaseIdentity = faqItems.find(
      (item) => item.question === "How do you remember my purchases without an account?",
    );
    const missingCredits = faqItems.find(
      (item) => item.question === "I paid but didn't receive my credits. What should I do?",
    );

    expect(purchaseIdentity?.answer).toContain("payment email and browser session");
    expect(missingCredits?.answer).toContain("payment ID");
    expect(purchaseIdentity?.answer).toContain("support@igfollowerexporter.com");
    expect(missingCredits?.answer).toContain("support@igfollowerexporter.com");
  });

  it("includes the follower-count explanation once with identical schema text", () => {
    const question = "Why is the exported follower count slightly different from the count shown on Instagram?";
    const answer = "Instagram's displayed follower count and the follower records currently available for export can occasionally differ slightly due to synchronization delays, recent follower changes, or account availability. IG Follower Exporter does not artificially limit the export — we include all follower records available at the time of your request.";
    expect(faqItems.filter((item) => item.question === question)).toEqual([{ question, answer }]);
    const schema = homepageStructuredData["@graph"].find((item) => item["@type"] === "FAQPage");
    expect(schema?.mainEntity?.filter((item) => item.name === question)).toEqual([
      { "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer } },
    ]);
  });

  it("escapes HTML-opening characters when serializing JSON-LD", () => {
    expect(serializeJsonLd({ value: "</script>" })).toBe('{"value":"\\u003c/script>"}');
  });
});
