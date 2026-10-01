import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity, type BillingIdentity } from "@/lib/billing/identity";
import { BillingConfigurationError, getBillingStore } from "@/lib/billing/store";
import {
  EXPORT_JOB_MAX_TOTAL_PAGES,
  UNFOLLOWER_SNAPSHOT_MAX_ROWS,
  getServerConfig,
  getTurnstileSecretKey,
} from "@/lib/config";
import { fetchInstagramProfile } from "@/lib/instagram/profile";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { TURNSTILE_UNFOLLOWER_TRACKER_ACTION } from "@/lib/security/turnstile-shared";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";
import {
  getUnfollowerTrackerStore,
  UnfollowerSnapshotAllowanceError,
  UnfollowerSnapshotTooLargeError,
} from "@/lib/unfollower-tracker/store";
import { createUnfollowerTrackerService } from "@/lib/unfollower-tracker/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function normalizeError(error: unknown): unknown {
  if (error instanceof InvalidInstagramHandleError) return new AppError("INVALID_USERNAME", 400, { cause: error });
  if (error instanceof BillingConfigurationError) return new AppError("CONFIGURATION_ERROR", 503, { cause: error });
  if (error instanceof UnfollowerSnapshotAllowanceError) return new AppError("INSUFFICIENT_ROW_ALLOWANCE", 402, { cause: error });
  if (error instanceof UnfollowerSnapshotTooLargeError) return new AppError("SNAPSHOT_TOO_LARGE", 422, { cause: error });
  if (error instanceof Error && error.message.includes("insufficient export allowance")) {
    return new AppError("ALLOWANCE_EXHAUSTED", 402, { cause: error });
  }
  return error;
}

function withCookie(response: NextResponse, identity?: BillingIdentity): NextResponse {
  if (identity) {
    const cookie = billingCookieHeader(identity);
    if (cookie) response.headers.append("Set-Cookie", cookie);
  }
  return response;
}

export async function POST(request: Request) {
  let identity: BillingIdentity | undefined;
  let profileFollowerCount: number | undefined;
  try {
    const body: unknown = await request.json();
    const handle = normalizeInstagramHandle(
      typeof body === "object" && body !== null && "handle" in body ? (body as { handle: unknown }).handle : undefined,
    );
    const turnstileToken = typeof body === "object" && body !== null && "turnstileToken" in body
      ? (body as { turnstileToken: unknown }).turnstileToken
      : undefined;

    await verifyTurnstileToken(turnstileToken, getTurnstileSecretKey(), {
      expectedAction: TURNSTILE_UNFOLLOWER_TRACKER_ACTION,
    });

    const config = getServerConfig();
    const profileResponse = await fetchInstagramProfile(handle, config.apiKey, config.maxPages);
    const profile = profileResponse.profile;
    profileFollowerCount = profile.followersCount;
    if (profile.isPrivate) {
      return NextResponse.json({
        state: "PRIVATE",
        handle: profile.username,
        message: "Private accounts aren't supported.",
      }, { headers: NO_STORE_HEADERS });
    }
    if (!profile.instagramUserId) throw new AppError("UPSTREAM_INVALID_RESPONSE", 502);

    const billingStore = getBillingStore();
    identity = await getOrCreateBillingIdentity(request, billingStore);
    const requestedRows = Math.max(1, profile.followersCount);
    const started = await getUnfollowerTrackerStore().start({
      subjectId: identity.subjectId,
      instagramUserId: profile.instagramUserId,
      username: profile.username,
      ...(profile.displayName ? { displayName: profile.displayName } : {}),
      ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
      profileFollowerCount: profile.followersCount,
      requestedRows,
      supportedSnapshotRows: UNFOLLOWER_SNAPSHOT_MAX_ROWS,
      maxTotalPages: EXPORT_JOB_MAX_TOTAL_PAGES,
    });
    const publicSnapshot = await createUnfollowerTrackerService().publicSnapshot(
      started.snapshot.id,
      identity.subjectId,
      started.kind === "reused",
    );
    return withCookie(NextResponse.json(publicSnapshot, {
      status: started.kind === "created" ? 201 : 200,
      headers: NO_STORE_HEADERS,
    }), identity);
  } catch (error) {
    if (error instanceof UnfollowerSnapshotAllowanceError && identity && profileFollowerCount !== undefined) {
      try {
        const billing = await getBillingStore().getStatus(identity.subjectId);
        return withCookie(NextResponse.json({
          error: {
            code: "INSUFFICIENT_ROW_ALLOWANCE",
            message: `More follower-row allowance is required to create a complete snapshot for this profile. This profile currently has about ${profileFollowerCount.toLocaleString("en-US")} followers, but your available allowance is ${billing.remainingRows.toLocaleString("en-US")} rows.`,
          },
        }, { status: 402, headers: NO_STORE_HEADERS }), identity);
      } catch { /* use the safe generic error below if status lookup fails */ }
    }
    const result = toErrorResponse(normalizeError(error));
    return withCookie(NextResponse.json(result.body, {
      status: result.status,
      headers: { ...NO_STORE_HEADERS, ...result.headers },
    }), identity);
  }
}
