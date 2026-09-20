import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { BillingConfigurationError, getBillingStore } from "@/lib/billing/store";
import {
  FollowerTrackerConfigurationError,
  getFollowerTrackerStore,
} from "@/lib/follower-tracker/store";
import type { TrackedAccountSummaryDto } from "@/lib/follower-tracker/types";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const billingStore = getBillingStore();
    const trackerStore = getFollowerTrackerStore();
    const identity = await getOrCreateBillingIdentity(request, billingStore);
    const trackedAccounts = await trackerStore.listTrackedAccounts(identity.subjectId);
    const accounts: TrackedAccountSummaryDto[] = trackedAccounts.map((account) => ({
      handle: account.instagramHandle,
      displayName: account.displayName,
      avatarUrl: account.avatarUrl,
      trackedAt: account.createdAt,
      latestFollowers: account.latestSnapshot?.followersCount ?? null,
      lastCheckedAt: account.latestSnapshot?.createdAt ?? null,
      snapshotCount: account.snapshotCount,
    }));

    const response = NextResponse.json({ accounts }, { headers: NO_STORE_HEADERS });
    const setCookie = billingCookieHeader(identity);
    if (setCookie) response.headers.append("Set-Cookie", setCookie);
    return response;
  } catch (error) {
    const code = error instanceof BillingConfigurationError
      || error instanceof FollowerTrackerConfigurationError
      ? "CONFIGURATION_ERROR"
      : "TRACKED_ACCOUNTS_UNAVAILABLE";
    return NextResponse.json(
      { error: { code } },
      { status: error instanceof BillingConfigurationError
        || error instanceof FollowerTrackerConfigurationError ? 503 : 500, headers: NO_STORE_HEADERS },
    );
  }
}
