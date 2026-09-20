import { describe, expect, it, vi } from "vitest";

import {
  cancelWaffoSubscription,
  WaffoCancellationError,
} from "@/lib/waffo/cancel-subscription";

describe("Waffo subscription cancellation", () => {
  it.each(["canceling", "canceled"] as const)(
    "calls the SDK with the server-selected order ID and accepts %s",
    async (status) => {
      const cancelSubscription = vi.fn().mockResolvedValue({
        orderId: "ORD_subscription",
        status,
      });

      await expect(cancelWaffoSubscription("ORD_subscription", {
        orders: { cancelSubscription },
      })).resolves.toEqual({ status });
      expect(cancelSubscription).toHaveBeenCalledWith({ orderId: "ORD_subscription" });
    },
  );

  it("rejects an unexpected status or mismatched returned order ID", async () => {
    await expect(cancelWaffoSubscription("ORD_subscription", {
      orders: {
        cancelSubscription: vi.fn().mockResolvedValue({
          orderId: "ORD_subscription",
          status: "active",
        }),
      },
    })).rejects.toBeInstanceOf(WaffoCancellationError);

    await expect(cancelWaffoSubscription("ORD_subscription", {
      orders: {
        cancelSubscription: vi.fn().mockResolvedValue({
          orderId: "ORD_someone_else",
          status: "canceling",
        }),
      },
    })).rejects.toBeInstanceOf(WaffoCancellationError);
  });
});
