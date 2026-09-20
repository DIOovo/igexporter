import "server-only";

import { createWaffoClient } from "@/lib/waffo/client";

export type WaffoCancellationStatus = "canceling" | "canceled";

export interface WaffoCancellationResult {
  status: WaffoCancellationStatus;
}

type CancellationClient = {
  orders: {
    cancelSubscription(input: { orderId: string }): Promise<{
      orderId: string;
      status: string;
    }>;
  };
};

export class WaffoCancellationError extends Error {
  constructor() {
    super("The subscription cancellation could not be confirmed.");
    this.name = "WaffoCancellationError";
  }
}

export async function cancelWaffoSubscription(
  providerSubscriptionId: string,
  client: CancellationClient = createWaffoClient(),
): Promise<WaffoCancellationResult> {
  const result = await client.orders.cancelSubscription({
    orderId: providerSubscriptionId,
  });

  if (
    result.orderId !== providerSubscriptionId
    || (result.status !== "canceling" && result.status !== "canceled")
  ) {
    throw new WaffoCancellationError();
  }

  return { status: result.status };
}
