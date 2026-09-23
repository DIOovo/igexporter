import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { getFollowerTrackerProCardState } from "@/lib/follower-tracker/pro-plan";

describe("Follower Tracker Pro card", () => {
  it("shows the upgrade action only for non-Pro plans", () => {
    expect(getFollowerTrackerProCardState({
      plan: "free",
      subscriptionStatus: null,
    })).toBe("upgrade");
    expect(getFollowerTrackerProCardState({
      plan: "starter",
      subscriptionStatus: null,
    })).toBe("upgrade");
  });

  it("treats support/admin Pro without a Waffo subscription as current Pro only", () => {
    expect(getFollowerTrackerProCardState({
      plan: "subscription",
      subscriptionStatus: null,
    })).toBe("current-pro");
  });

  it("distinguishes active and canceling Waffo subscriptions", () => {
    expect(getFollowerTrackerProCardState({
      plan: "subscription",
      subscriptionStatus: "active",
    })).toBe("active-subscription");
    expect(getFollowerTrackerProCardState({
      plan: "subscription",
      subscriptionStatus: "canceling",
    })).toBe("canceling-subscription");
    expect(getFollowerTrackerProCardState({
      plan: "pro_49",
      subscriptionStatus: "active",
    })).toBe("active-subscription");
  });

  it("leaves canceled and past-due Pro entitlement presentation to the billing plan", () => {
    expect(getFollowerTrackerProCardState({
      plan: "subscription",
      subscriptionStatus: "canceled",
    })).toBe("current-pro");
    expect(getFollowerTrackerProCardState({
      plan: "subscription",
      subscriptionStatus: "past_due",
    })).toBe("current-pro");
  });

  it("reuses billing status and SubscriptionManagement without exposing a Waffo order ID", async () => {
    const [trackerPlan, subscriptionManagement, exportCredits] = await Promise.all([
      readFile(new URL("../components/follower-tracker-pro-plan.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/subscription-management.tsx", import.meta.url), "utf8"),
      readFile(new URL("../components/export-credits.tsx", import.meta.url), "utf8"),
    ]);

    expect(trackerPlan).toContain('fetch("/api/billing/status"');
    expect(trackerPlan).toContain("<SubscriptionManagement");
    expect(trackerPlan).toContain("Current plan: Pro");
    expect(trackerPlan).toContain("<PricingCheckoutButton");
    expect(trackerPlan).not.toMatch(/orderId|provider_subscription_id|providerSubscriptionId/);
    expect(subscriptionManagement).toContain('fetch("/api/billing/cancel-subscription"');
    expect(subscriptionManagement).toContain("Cancellation scheduled");
    expect(subscriptionManagement).toContain("billingPeriodEnd");
    expect(exportCredits).toContain("<SubscriptionManagement");
  });
});
