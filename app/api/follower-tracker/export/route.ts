import { reportAction } from "@/lib/pvuv/server";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity, type BillingIdentity } from "@/lib/billing/identity";
import { BillingConfigurationError, getBillingStore } from "@/lib/billing/store";
import { generateTrackerCsv } from "@/lib/follower-tracker/csv";
import { toSnapshotDto } from "@/lib/follower-tracker/service";
import { FollowerTrackerConfigurationError, getFollowerTrackerStore } from "@/lib/follower-tracker/store";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";
import { getTrackingStore } from "@/lib/tracking/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let identity: BillingIdentity | undefined;
  try {
    const url = new URL(request.url);
    const handle = normalizeInstagramHandle(url.searchParams.get("handle") ?? undefined);

    const billingStore = getBillingStore();
    const trackerStore = getFollowerTrackerStore();
    identity = await getOrCreateBillingIdentity(request, billingStore);
    const status = await getTrackingStore().getStatus(identity.subjectId);
    if (status.capacityLimit <= 0) {
      throw new AppError("UPGRADE_REQUIRED", 402);
    }

    const account = await trackerStore.findTrackedAccount(identity.subjectId, handle);
    if (!account) {
      throw new AppError("ACCOUNT_NOT_FOUND", 404);
    }

    const snapshots = await trackerStore.listSnapshots(account.id);
    const csv = generateTrackerCsv(snapshots.map(toSnapshotDto));
    const safeFilename = handle.replace(/[^A-Za-z0-9._-]/g, "_");

    const headers = new Headers({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFilename}-followers-history.csv"`,
      ...NO_STORE_HEADERS,
    });
    const setCookie = billingCookieHeader(identity);
    if (setCookie) headers.append("Set-Cookie", setCookie);

    await reportAction(request, "tracker_csv_download", randomUUID(), identity.subjectId, { product_line: "tracking" });
    return new Response(csv, { status: 200, headers });
  } catch (error) {
    const normalized = error instanceof InvalidInstagramHandleError
      ? new AppError("INVALID_USERNAME", 400, { cause: error })
      : error instanceof BillingConfigurationError || error instanceof FollowerTrackerConfigurationError
        ? new AppError("CONFIGURATION_ERROR", 503, { cause: error })
        : error;
    const response = toErrorResponse(normalized);
    const json = NextResponse.json(response.body, {
      status: response.status,
      headers: { ...NO_STORE_HEADERS, ...response.headers },
    });
    if (identity) {
      const setCookie = billingCookieHeader(identity);
      if (setCookie) json.headers.append("Set-Cookie", setCookie);
    }
    return json;
  }
}
