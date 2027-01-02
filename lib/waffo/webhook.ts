import "server-only";

import {
  verifyWebhook,
  WebhookEventType,
  type WebhookEvent,
  type WebhookEventData,
} from "@waffo/pancake-ts";

import { isPurchasablePlan } from "@/lib/pricing";
import {
  recognizeWaffoProduct,
  type RecognizedWaffoPurchase,
  type WaffoRuntimeEnvironment,
} from "@/lib/waffo/config";

export const WAFFO_SIGNATURE_HEADER = "x-waffo-signature";

type WaffoEventData = WebhookEventData & {
  planPrice?: { total?: unknown; subtotal?: unknown } | null;
  planChange?: { chargedAmount?: unknown; effectiveDate?: unknown } | null;
};

export type VerifiedWaffoEvent = WebhookEvent<WaffoEventData>;

type WaffoWebhookVerifier = (
  rawBody: string,
  signature: string | null,
  options: { environment: WaffoRuntimeEnvironment },
) => VerifiedWaffoEvent;

export type WaffoFulfillmentHandler = (
  event: VerifiedWaffoEvent,
  purchase: RecognizedWaffoPurchase,
) => Promise<void>;

/**
 * A future durable store must make this operation atomic: either run `work`
 * exactly once for the delivery ID, or report that it was already processed.
 */
export interface WaffoEventProcessor {
  runOnce(
    deliveryId: string,
    work: () => Promise<void>,
  ): Promise<"processed" | "duplicate">;
}

export interface WaffoFulfillmentHandlers {
  orderCompleted?: WaffoFulfillmentHandler;
  subscriptionActivated?: WaffoFulfillmentHandler;
  subscriptionPaymentSucceeded?: WaffoFulfillmentHandler;
  subscriptionRenewed?: WaffoFulfillmentHandler;
  subscriptionRecovered?: WaffoFulfillmentHandler;
  subscriptionPlanChanged?: WaffoFulfillmentHandler;
  subscriptionPlanChangeScheduled?: WaffoFulfillmentHandler;
  subscriptionPlanChangeFailed?: WaffoFulfillmentHandler;
  subscriptionCanceling?: WaffoFulfillmentHandler;
  subscriptionUncanceled?: WaffoFulfillmentHandler;
  subscriptionCanceled?: WaffoFulfillmentHandler;
  subscriptionPastDue?: WaffoFulfillmentHandler;
}

export type WaffoDispatchStatus =
  | "duplicate"
  | "ignored"
  | "processed"
  | "recognized_no_entitlement"
  | "unknown_product_no_entitlement";

export interface WaffoDispatchOutcome {
  status: WaffoDispatchStatus;
  purchase: RecognizedWaffoPurchase | null;
}

export function verifyWaffoWebhook(
  rawBody: string,
  signature: string | null,
  runtimeEnvironment: WaffoRuntimeEnvironment,
  verifier: WaffoWebhookVerifier = (payload, header, options) =>
    verifyWebhook<WaffoEventData>(payload, header, options),
): VerifiedWaffoEvent {
  const event = verifier(rawBody, signature, {
    environment: runtimeEnvironment,
  });

  if (event.mode !== runtimeEnvironment) {
    throw new Error("Webhook mode does not match the configured Waffo environment.");
  }

  return event;
}

function selectFulfillmentHandler(
  eventType: string,
  handlers: WaffoFulfillmentHandlers,
): WaffoFulfillmentHandler | undefined | null {
  switch (eventType) {
    case WebhookEventType.OrderCompleted:
      return handlers.orderCompleted;
    case WebhookEventType.SubscriptionActivated:
      return handlers.subscriptionActivated;
    case WebhookEventType.SubscriptionPaymentSucceeded:
      return handlers.subscriptionPaymentSucceeded;
    case WebhookEventType.SubscriptionCanceling:
      return handlers.subscriptionCanceling;
    case WebhookEventType.SubscriptionUncanceled:
      return handlers.subscriptionUncanceled;
    case WebhookEventType.SubscriptionRenewed:
      return handlers.subscriptionRenewed;
    case WebhookEventType.SubscriptionRecovered:
      return handlers.subscriptionRecovered;
    case WebhookEventType.SubscriptionPlanChanged:
      return handlers.subscriptionPlanChanged;
    case WebhookEventType.SubscriptionPlanChangeScheduled:
      return handlers.subscriptionPlanChangeScheduled;
    case WebhookEventType.SubscriptionPlanChangeFailed:
      return handlers.subscriptionPlanChangeFailed;
    case WebhookEventType.SubscriptionCanceled:
      return handlers.subscriptionCanceled;
    case WebhookEventType.SubscriptionPastDue:
      return handlers.subscriptionPastDue;
    default:
      return null;
  }
}

export function recognizeWaffoPurchase(
  event: VerifiedWaffoEvent,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): RecognizedWaffoPurchase | null {
  const metadata = event.data.orderMetadata;
  const purchase = recognizeWaffoProduct(metadata?.productId, environment);

  if (!purchase || !isPurchasablePlan(metadata?.plan) || metadata.plan !== purchase.plan) {
    return null;
  }

  return purchase;
}

export async function dispatchWaffoEvent(
  event: VerifiedWaffoEvent,
  options: {
    environment?: Readonly<Record<string, string | undefined>>;
    handlers?: WaffoFulfillmentHandlers;
    processor?: WaffoEventProcessor;
  } = {},
): Promise<WaffoDispatchOutcome> {
  const handler = selectFulfillmentHandler(event.eventType, options.handlers ?? {});

  if (handler === null) {
    return { status: "ignored", purchase: null };
  }

  const purchase = recognizeWaffoPurchase(event, options.environment);
  if (!purchase) {
    return { status: "unknown_product_no_entitlement", purchase: null };
  }

  // No entitlement handler is wired in this phase. A verified event is safely
  // acknowledged without pretending that access or rows were granted.
  if (!handler) {
    return { status: "recognized_no_entitlement", purchase };
  }

  // Never permit fulfillment without a durable, atomic idempotency boundary.
  if (!options.processor) {
    throw new Error("Durable Waffo webhook idempotency is required for fulfillment.");
  }

  const status = await options.processor.runOnce(event.id, () => handler(event, purchase));
  return { status, purchase };
}
