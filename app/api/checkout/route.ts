import { NextResponse } from "next/server";
import { WaffoPancakeError } from "@waffo/pancake-ts";

import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { createWaffoCheckout } from "@/lib/waffo/checkout";
import {
  isWaffoPlan,
  WaffoConfigurationError,
  WaffoPlanUnavailableError,
} from "@/lib/waffo/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(
  code: string,
  status: number,
  developmentDiagnostic?: Record<string, unknown>,
) {
  return NextResponse.json(
    {
      error: {
        code,
        ...(process.env.NODE_ENV === "development" && developmentDiagnostic
          ? { diagnostic: developmentDiagnostic }
          : {}),
      },
    },
    { status, headers: NO_STORE_HEADERS },
  );
}

function getCheckoutDiagnostic(error: unknown): Record<string, unknown> {
  if (error instanceof WaffoPancakeError) {
    return {
      errors: error.errors.map(({ layer, message }) => ({ layer, message })),
      status: error.status,
    };
  }

  return {
    errorType: error instanceof Error ? error.name : "UnknownError",
  };
}

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_REQUEST", 400);
  }

  const plan = typeof body === "object" && body !== null && "plan" in body
    ? (body as { plan: unknown }).plan
    : undefined;

  if (!isWaffoPlan(plan)) {
    return errorResponse("INVALID_PLAN", 400);
  }

  try {
    const checkout = await createWaffoCheckout(plan);
    const checkoutUrl = new URL(checkout.checkoutUrl);

    if (checkoutUrl.protocol !== "https:") {
      throw new Error("Waffo returned a non-HTTPS checkout URL.");
    }

    return NextResponse.json(
      {
        checkoutUrl: checkoutUrl.toString(),
        expiresAt: checkout.expiresAt,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof WaffoConfigurationError) {
      return errorResponse("PAYMENT_NOT_CONFIGURED", 503);
    }
    if (error instanceof WaffoPlanUnavailableError) {
      return errorResponse("INVALID_PLAN", 400);
    }

    const diagnostic = getCheckoutDiagnostic(error);
    console.error("Waffo checkout creation failed", diagnostic);
    return errorResponse("CHECKOUT_CREATION_FAILED", 502, diagnostic);
  }
}
