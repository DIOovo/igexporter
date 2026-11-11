import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import {
  EXPORT_JOB_DOWNLOAD_HOURS,
  EXPORT_JOB_DOWNLOAD_TTL_SECONDS,
} from "@/lib/export-jobs/constants";
import { paidPlans } from "@/lib/pricing";
import { faqItems } from "@/lib/faq";
import { homepageStructuredData } from "@/lib/structured-data";

describe("production pricing configuration", () => {
  it("publishes current public pricing in the FAQ and identical FAQPage answers", () => {
    const faq = faqItems.find((item) => item.question === "Is this IG Follower Export Tool free?");
    expect(faq?.answer).toContain("Free includes 20 Export Credits (up to 200 follower rows)");
    expect(faq?.answer).toContain("Starter Export Pack is $19 for 300 Export Credits (up to 3,000 follower rows)");
    expect(faq?.answer).toContain("Advanced Export Pack is $39 for 800 Export Credits (up to 8,000 follower rows)");
    expect(faq?.answer).toContain("Scale is $149 for 5,000 Export Credits (up to 50,000 follower rows)");
    expect(faq?.answer).toContain("one-time payments");
    expect(faq?.answer).toContain("valid for 12 months from purchase");
    expect(faq?.answer).toContain("Pro Monthly is a monthly subscription at $49/month with 2,500 Export Credits (up to 25,000 follower rows) per month");
    const schemas = homepageStructuredData["@graph"].filter((item) => item["@type"] === "FAQPage");
    expect(schemas).toHaveLength(1);
    expect(schemas[0].mainEntity).toEqual(faqItems.map((item) => ({
      "@type": "Question", name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })));
    expect(JSON.stringify(schemas)).not.toMatch(/\$29|8,000 (?:follower |data )?rows(?:\/| per )month/);
  });
  it("keeps the approved prices and row allowances in one shared source", () => {
    expect(paidPlans.starter).toMatchObject({
      price: 19,
      billing: "one_time",
      rows: 3_000,
    });
    expect(paidPlans.scale).toMatchObject({
      price: 39,
      billing: "one_time",
      rows: 8_000,
    });
    expect(paidPlans.scale_pack).toMatchObject({
      key: "scale_pack",
      name: "Scale",
      price: 149,
      billing: "one_time",
      rows: 50_000,
    });
    expect(paidPlans.subscription).toMatchObject({
      price: 29,
      billing: "monthly",
      rows: 8_000,
    });
    expect(paidPlans.pro_49).toMatchObject({
      price: 49,
      billing: "monthly",
      rows: 25_000,
    });
    expect(EXPORT_JOB_DOWNLOAD_HOURS).toBe(24);
    expect(EXPORT_JOB_DOWNLOAD_TTL_SECONDS).toBe(86_400);
  });

  it("includes 12-month validity in every one-time Export pack description", () => {
    for (const key of ["starter", "scale", "scale_pack"] as const) {
      expect(paidPlans[key].description).toContain("valid for 12 months from purchase");
    }
  });

  it("explains successful-row charging without changing plan allowances", async () => {
    const source = await readFile(
      new URL("../components/pricing-section.tsx", import.meta.url),
      "utf8",
    );
    expect(source).toContain(
      "Export Credits are used only when follower records are successfully exported",
    );
    expect(source).toContain("rows that cannot");
    expect(source).toContain("do not use your Credits");
  });

  it("gives homepage visitors a lightweight Tracking price cue near the all-plans link", async () => {
    const homepage = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
    const pricing = await readFile(new URL("../components/pricing-section.tsx", import.meta.url), "utf8");
    expect(homepage).toContain("Free follower-count tracking · Identity-level Tracking from $4.99/week");
    expect(pricing).toContain('href="/pricing"');
    expect(pricing).not.toContain("Tracking from $4.99/week");
  });
});
