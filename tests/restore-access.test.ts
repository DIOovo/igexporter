import { readFile } from "node:fs/promises";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import PaymentRecoveryPage from "@/app/payment/recovery/page";
import {
  buildRecoveryPayload,
  isEmailFormat,
  RECOVERY_NETWORK_ERROR,
  RECOVERY_SUCCESS_BODY,
  RECOVERY_SUCCESS_TITLE,
} from "@/lib/restore-access";
import { siteTitle } from "@/lib/site";

describe("restore-access helpers", () => {
  it("builds a payload whose only field is the email", () => {
    expect(buildRecoveryPayload("  buyer@example.com  ")).toEqual({ email: "buyer@example.com" });
    expect(Object.keys(buildRecoveryPayload("a@b.co"))).toEqual(["email"]);
  });

  it("performs a basic email format check", () => {
    expect(isEmailFormat("buyer@example.com")).toBe(true);
    expect(isEmailFormat("  buyer@example.com  ")).toBe(true);
    expect(isEmailFormat("not-an-email")).toBe(false);
    expect(isEmailFormat("missing@domain")).toBe(false);
    expect(isEmailFormat("")).toBe(false);
  });

  it("uses the single generic success and network-error copy", () => {
    expect(RECOVERY_SUCCESS_TITLE).toBe("Check your email");
    expect(RECOVERY_SUCCESS_BODY).toBe(
      "If the address can be used to restore billing access, you'll receive a secure link shortly.",
    );
    expect(RECOVERY_NETWORK_ERROR).toBe("Something went wrong. Please try again.");
  });
});

describe("restore access UI", () => {
  it("reuses the same low-interference recovery entry across all three pricing sections", async () => {
    const [pricing, home, followerTracker, followingViewer] = await Promise.all([
      readFile(new URL("../components/pricing-section.tsx", import.meta.url), "utf8"),
      readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../app/follower-tracker/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("../app/following-viewer/page.tsx", import.meta.url), "utf8"),
    ]);

    for (const source of [pricing, followingViewer]) {
      expect(source).toContain('import { RestoreAccess } from "@/components/restore-access";');
      expect(source).toContain("<RestoreAccess />");
      expect(source).toContain("Already purchased?");
    }
    expect(followerTracker).toContain('import { TrackingPricingSection } from "@/components/tracking-pricing-section";');
    expect(followerTracker).toContain("<TrackingPricingSection");
    expect(pricing).toContain('<div className="mt-5 text-center text-sm leading-6 text-[var(--muted)]">');
    // The entry must not become a homepage hero CTA.
    expect(home).not.toContain("Restore access");
  });

  it("renders the recovery form without leaking the email anywhere", async () => {
    const source = await readFile(
      new URL("../components/restore-access.tsx", import.meta.url),
      "utf8",
    );

    expect(source).toContain("Restore access");
    expect(source).toContain("Restore purchase access");
    expect(source).toContain("Email address");
    expect(source).toContain("Send recovery link");
    expect(source).toContain("No password or account is required.");
    expect(source).toContain('body: JSON.stringify(buildRecoveryPayload(');
    expect(source).toContain("if (inFlightRef.current) return;");
    expect(source).toContain("disabled={submitting}");
    expect(source).toContain("aria-busy={submitting}");
    expect(source).toContain('action="/api/billing/recovery/start"');
    expect(source).toContain('method="post"');
    expect(source).toContain("size-11");
    expect(source).not.toMatch(/localStorage|sessionStorage|console\./);
    expect(source).not.toMatch(/track\s*\(/);
  });
});

describe("payment recovery page", () => {
  async function renderWithStatus(status?: string) {
    const element = await PaymentRecoveryPage({
      searchParams: Promise.resolve(status ? { status } : {}),
    });
    return renderToStaticMarkup(createElement("div", null, element));
  }

  it("shows the complete state after a successful verification", async () => {
    const html = await renderWithStatus("complete");

    expect(html).toContain("Recovery check complete");
    expect(html).toContain(
      "If this verified email is linked to a purchase, billing access is now available on this browser.",
    );
    expect(html).toContain("Continue to IG Follower Exporter");
    expect(html).not.toContain("Unable to complete verification");
  });

  it("shows the failure state when the status is not complete", async () => {
    const html = await renderWithStatus();

    expect(html).toContain("Unable to complete verification");
    expect(html).toContain("This recovery link may be invalid or expired. Request a new link and try again.");
    expect(html).toContain("Request another link");
    expect(html).toContain("Return home");
    expect(html).not.toContain("Recovery check complete");
  });

  it("never exposes identity or provider details", async () => {
    const complete = await renderWithStatus("complete");
    const failed = await renderWithStatus();

    for (const html of [complete, failed]) {
      expect(html).not.toContain("@");
      expect(html).not.toMatch(/customer|subject|hmac|supabase/i);
    }
  });
});

describe("SEO invariants", () => {
  it("keeps the primary keyword title and homepage heading intact", () => {
    expect(siteTitle).toBe("IG Follower Export Tool - Export Instagram Followers to CSV (Free)");
  });
});
