import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity, type BillingIdentity } from "@/lib/billing/identity";
import { BillingConfigurationError, getBillingStore } from "@/lib/billing/store";
import { generateFollowersCsv } from "@/lib/csv/generate-followers-csv";
import { ESTIMATED_FOLLOWERS_PAGE_SIZE, getServerConfig, getTurnstileSecretKey } from "@/lib/config";
import { fetchInstagramFollowers } from "@/lib/instagram/followers";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { TURNSTILE_EXPORT_ACTION, verifyTurnstileToken } from "@/lib/security/turnstile";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  let identity: BillingIdentity | undefined;
  let reservation: { usageId: string } | undefined;
  let store: ReturnType<typeof getBillingStore> | undefined;
  let diagnosticStage = "export:start";

  console.log(diagnosticStage);

  try {
    const body: unknown = await request.json();
    const rawHandle = typeof body === "object" && body !== null && "handle" in body
      ? (body as { handle: unknown }).handle
      : undefined;
    const turnstileToken = typeof body === "object" && body !== null && "turnstileToken" in body
      ? (body as { turnstileToken: unknown }).turnstileToken
      : undefined;
    const handle = normalizeInstagramHandle(rawHandle);

    // Cloudflare WAF makes the production rate-limit decision before this Route runs.
    await verifyTurnstileToken(turnstileToken, getTurnstileSecretKey(), {
      expectedAction: TURNSTILE_EXPORT_ACTION,
    });
    diagnosticStage = "turnstile:passed";
    console.log(diagnosticStage);

    const { apiKey, maxPages } = getServerConfig();
    diagnosticStage = "server-config:passed";
    console.log(diagnosticStage);
    store = getBillingStore();
    diagnosticStage = "billing-store:created";
    console.log(diagnosticStage);
    identity = await getOrCreateBillingIdentity(request, store);
    const requestedRows = Math.min(
      maxPages * ESTIMATED_FOLLOWERS_PAGE_SIZE,
      2_000_000_000,
    );
    const reserved = await store.reserveRows(identity.subjectId, requestedRows);
    diagnosticStage = "reserveRows:passed";
    console.log(diagnosticStage);
    reservation = reserved;
    if (reserved.reservedRows <= 0) throw new AppError("ALLOWANCE_EXHAUSTED", 402);

    diagnosticStage = "followers-fetch:start";
    console.log(diagnosticStage);
    const fetched = await fetchInstagramFollowers(handle, maxPages, {
      apiKey,
      maxRows: reserved.reservedRows,
    });
    const followers = fetched.followers.slice(0, reserved.reservedRows);
    const allowanceLimited = fetched.followers.length > followers.length;
    const result = allowanceLimited
      ? { ...fetched, followers, partial: true as const, stopReason: "allowance_limit" as const }
      : { ...fetched, followers };
    const csv = generateFollowersCsv(result.followers);
    await store.settleRows(reserved.usageId, result.followers.length);
    reservation = undefined;
    const safeFilename = handle.replace(/[^A-Za-z0-9._-]/g, "_");

    const headers = new Headers({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFilename}-followers.csv"`,
      ...NO_STORE_HEADERS,
      "X-Export-Pages": String(result.pagesFetched),
      "X-Export-Followers": String(result.followers.length),
      "X-Export-Credits": String(result.creditsUsed),
      "X-Export-Partial": String(result.partial),
      "X-Export-Stop-Reason": result.stopReason,
      "X-Export-Page-Sizes": result.pageSizes.join(","),
      "X-Export-Rows-Remaining": String(reserved.remainingRows + reserved.reservedRows - result.followers.length),
    });
    const setCookie = billingCookieHeader(identity);
    if (setCookie) headers.append("Set-Cookie", setCookie);
    return new Response(csv, {
      status: 200,
      headers,
    });
  } catch (error) {
    const caughtError = error instanceof Error ? error : undefined;
    console.error("export:error-stage", {
      stage: diagnosticStage,
      errorName: caughtError?.name ?? "NonErrorThrown",
      errorMessage: caughtError?.message ?? "A non-Error value was thrown.",
      isBillingConfigurationError: error instanceof BillingConfigurationError,
      isAppError: error instanceof AppError,
      errorStackFirstFiveLines: caughtError?.stack
        ?.split("\n")
        .slice(0, 5)
        .join("\n"),
    });

    if (reservation && store) {
      try {
        await store.releaseRows(reservation.usageId);
      } catch {
        console.error("Export row reservation release failed", { usageId: reservation.usageId });
      }
    }
    const normalizedError = error instanceof InvalidInstagramHandleError
      ? new AppError("INVALID_USERNAME", 400, { cause: error })
      : error instanceof BillingConfigurationError
        ? new AppError("CONFIGURATION_ERROR", 503, { cause: error })
      : error;
    const response = toErrorResponse(normalizedError);
    const jsonResponse = NextResponse.json(response.body, {
      status: response.status,
      headers: { ...NO_STORE_HEADERS, ...response.headers },
    });
    if (identity) {
      const setCookie = billingCookieHeader(identity);
      if (setCookie) jsonResponse.headers.append("Set-Cookie", setCookie);
    }
    return jsonResponse;
  }
}
