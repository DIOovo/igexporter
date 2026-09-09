import { NextResponse } from "next/server";

import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import {
  getWaffoRuntimeEnvironment,
  WaffoConfigurationError,
} from "@/lib/waffo/config";
import {
  dispatchWaffoEvent,
  verifyWaffoWebhook,
  WAFFO_SIGNATURE_HEADER,
} from "@/lib/waffo/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  const signature = request.headers.get(WAFFO_SIGNATURE_HEADER);

  if (!signature) {
    return response({ error: { code: "MISSING_SIGNATURE" } }, 400);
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
    const outcome = await dispatchWaffoEvent(event);

    console.info("Waffo webhook received", {
      billing: outcome.purchase?.billing,
      deliveryId: event.id,
      eventId: event.eventId,
      eventType: event.eventType,
      mode: event.mode,
      orderId: event.data.orderId,
      plan: outcome.purchase?.plan,
      repeatExports: outcome.purchase?.repeatExports,
      result: outcome.status,
      rows: outcome.purchase?.rows,
      storeId: event.storeId,
    });

    return response({ received: true, result: outcome.status });
  } catch {
    return response({ error: { code: "WEBHOOK_PROCESSING_FAILED" } }, 500);
  }
}
