import { NextResponse } from "next/server";

import { BillingConfigurationError } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import {
  getWaffoRuntimeEnvironment,
  WaffoConfigurationError,
} from "@/lib/waffo/config";
import {
  verifyWaffoWebhook,
  WAFFO_SIGNATURE_HEADER,
} from "@/lib/waffo/webhook";
import { fulfillVerifiedWaffoEvent } from "@/lib/waffo/fulfillment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  const signature = request.headers.get(WAFFO_SIGNATURE_HEADER);

  if (!signature) {
    return response({ error: { code: "MISSING_SIGNATURE" } }, 401);
  }

  const rawBody = await request.text();

  let runtimeEnvironment;
  try {
    runtimeEnvironment = getWaffoRuntimeEnvironment();
  } catch (error) {
    if (error instanceof WaffoConfigurationError) {
      return response({ error: { code: "PAYMENT_NOT_CONFIGURED" } }, 503);
    }
    return response({ error: { code: "WEBHOOK_PROCESSING_FAILED" } }, 500);
  }

  let event;
  try {
    event = verifyWaffoWebhook(rawBody, signature, runtimeEnvironment);
  } catch {
    return response({ error: { code: "INVALID_SIGNATURE" } }, 401);
  }

  try {
    const outcome = await fulfillVerifiedWaffoEvent(event, { reportAnalytics: true });

    console.info("Waffo webhook received", {
      deliveryId: event.id,
      eventId: event.eventId,
      eventType: event.eventType,
      mode: event.mode,
      orderId: event.data.orderId,
      plan: outcome.plan,
      result: outcome.result,
      storeId: event.storeId,
    });

    return response({ received: true, result: outcome.result });
  } catch (error) {
    console.error("Waffo webhook fulfillment failed", error);
    if (error instanceof WaffoConfigurationError || error instanceof BillingConfigurationError) {
      return response({ error: { code: "PAYMENT_NOT_CONFIGURED" } }, 503);
    }
    const message = process.env.NODE_ENV === "development" && error instanceof Error
      ? error.message
      : undefined;
    return response({
      error: {
        code: "WEBHOOK_PROCESSING_FAILED",
        ...(message ? { message } : {}),
      },
    }, 500);
  }
}
