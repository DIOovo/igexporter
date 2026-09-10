import "server-only";

import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { BillingConfigurationError } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { WaffoConfigurationError } from "@/lib/waffo/config";
import { fulfillVerifiedWaffoEvent } from "@/lib/waffo/fulfillment";
import type { VerifiedWaffoEvent } from "@/lib/waffo/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function matchesDebugSecret(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const providedBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  return providedBytes.length === expectedBytes.length
    && timingSafeEqual(providedBytes, expectedBytes);
}

// This isolated cast preserves the captured payload exactly as supplied. Missing
// SDK fields are not synthesized, so the normal fulfillment rules still decide
// whether the event is recognized and trusted.
const CAPTURED_EVENT = {
  id: "PAY_1bcUyACnfBqsvuTMBy5PYf",
  eventId: "PAY_1bcUyACnfBqsvuTMBy5PYf",
  eventType: "order.completed",
  mode: "prod",
  storeId: "STO_6GGTmVzLrgYF2EgWFRdezt",
  data: {
    amount: "1.00",
    currency: "USD",
    orderId: "ORD_41oV7VlqFuWc5q4Rw8aEmm",
    orderStatus: "completed",
    paymentStatus: "succeeded",
    orderMerchantExternalId: "85dab4f0-905f-4853-aa9c-d8661d6695ac",
    orderMetadata: {
      plan: "starter",
      checkoutRef: "85dab4f0-905f-4853-aa9c-d8661d6695ac",
      environment: "prod",
      integration: "igfollowerexporter",
      productId: "PROD_7gTEzxSGtlOk9n06zlhX80",
    },
  },
} as unknown as VerifiedWaffoEvent;

export async function POST(request: Request) {
  const expectedSecret = process.env.DEBUG_WAFFO_REPLAY_SECRET?.trim();
  if (!expectedSecret) {
    return response({ error: { code: "DEBUG_REPLAY_NOT_CONFIGURED" } }, 503);
  }
  if (!matchesDebugSecret(request.headers.get("x-debug-secret"), expectedSecret)) {
    return response({ error: { code: "UNAUTHORIZED" } }, 401);
  }

  try {
    const outcome = await fulfillVerifiedWaffoEvent(CAPTURED_EVENT);
    if (outcome.result === "ignored") {
      return response({
        replayed: true,
        result: outcome.result,
        plan: outcome.plan,
        diagnostic: {
          code: "CAPTURED_EVENT_NOT_RECOGNIZED",
          message: "The existing fulfillment rules did not recognize the captured event. No billing data was changed.",
        },
      }, 422);
    }
    return response({ replayed: true, result: outcome.result, plan: outcome.plan });
  } catch (error) {
    console.error("Waffo debug replay failed", error);
    if (error instanceof WaffoConfigurationError || error instanceof BillingConfigurationError) {
      return response({ error: { code: "PAYMENT_NOT_CONFIGURED" } }, 503);
    }
    return response({
      error: {
        code: "WAFFO_REPLAY_FAILED",
        message: error instanceof Error ? error.message : "Unknown replay error.",
      },
    }, 500);
  }
}
