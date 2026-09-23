import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity, type BillingIdentity } from "@/lib/billing/identity";
import { BillingConfigurationError, getBillingStore } from "@/lib/billing/store";
import { FollowerTrackerConfigurationError, getFollowerTrackerStore } from "@/lib/follower-tracker/store";
import {
  assertCanTrack,
  buildTrackerState,
  recordSnapshot,
  toSnapshotDto,
} from "@/lib/follower-tracker/service";
import type { FollowerTrackerHistory } from "@/lib/follower-tracker/types";
import { getServerConfig } from "@/lib/config";
import { fetchInstagramProfile } from "@/lib/instagram/profile";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { isProPlan } from "@/lib/pricing";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readHandle(body: unknown): unknown {
  return typeof body === "object" && body !== null && "handle" in body
    ? (body as { handle: unknown }).handle
    : undefined;
}

function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof InvalidInstagramHandleError) {
    return new AppError("INVALID_USERNAME", 400, { cause: error });
  }
  if (error instanceof BillingConfigurationError || error instanceof FollowerTrackerConfigurationError) {
    return new AppError("CONFIGURATION_ERROR", 503, { cause: error });
  }
  return new AppError("EXPORT_FAILED", 500, { cause: error });
}

function withIdentityCookie(response: NextResponse | Response, identity?: BillingIdentity): void {
  if (!identity) return;
  const setCookie = billingCookieHeader(identity);
  if (setCookie) response.headers.append("Set-Cookie", setCookie);
}

export async function POST(request: Request) {
  let identity: BillingIdentity | undefined;
  try {
    const body: unknown = await request.json();
    const handle = normalizeInstagramHandle(readHandle(body));
    const { apiKey, maxPages } = getServerConfig();

    const billingStore = getBillingStore();
    const trackerStore = getFollowerTrackerStore();
    identity = await getOrCreateBillingIdentity(request, billingStore);
    const status = await billingStore.getStatus(identity.subjectId);
    const isPro = isProPlan(status.plan);

    const existing = await assertCanTrack(trackerStore, identity.subjectId, handle, isPro);
    const profile = await fetchInstagramProfile(handle, apiKey, maxPages);
    if (profile.profile.isPrivate) {
      throw new AppError("PRIVATE_ACCOUNT", 403);
    }

    const { snapshots, snapshotCreated } = await recordSnapshot(
      trackerStore,
      existing,
      identity.subjectId,
      handle,
      profile.profile,
    );

    const state = buildTrackerState({
      handle,
      isPro,
      profile: profile.profile,
      snapshots,
      snapshotCreated,
    });

    const response = NextResponse.json(state, { headers: NO_STORE_HEADERS });
    withIdentityCookie(response, identity);
    return response;
  } catch (error) {
    const response = toErrorResponse(normalizeError(error));
    const json = NextResponse.json(response.body, {
      status: response.status,
      headers: { ...NO_STORE_HEADERS, ...response.headers },
    });
    withIdentityCookie(json, identity);
    return json;
  }
}

export async function GET(request: Request) {
  let identity: BillingIdentity | undefined;
  try {
    const url = new URL(request.url);
    const handle = normalizeInstagramHandle(url.searchParams.get("handle") ?? undefined);

    const billingStore = getBillingStore();
    const trackerStore = getFollowerTrackerStore();
    identity = await getOrCreateBillingIdentity(request, billingStore);
    const status = await billingStore.getStatus(identity.subjectId);
    const isPro = isProPlan(status.plan);

    const account = await trackerStore.findTrackedAccount(identity.subjectId, handle);
    const snapshots = account ? await trackerStore.listSnapshots(account.id) : [];

    const history: FollowerTrackerHistory = {
      handle,
      isPro,
      found: account !== null,
      trackedAt: account?.createdAt ?? null,
      displayName: account?.displayName ?? null,
      avatarUrl: account?.avatarUrl ?? null,
      snapshotCount: snapshots.length,
      snapshots: snapshots.map(toSnapshotDto),
    };

    const response = NextResponse.json(history, { headers: NO_STORE_HEADERS });
    withIdentityCookie(response, identity);
    return response;
  } catch (error) {
    const response = toErrorResponse(normalizeError(error));
    const json = NextResponse.json(response.body, {
      status: response.status,
      headers: { ...NO_STORE_HEADERS, ...response.headers },
    });
    withIdentityCookie(json, identity);
    return json;
  }
}
