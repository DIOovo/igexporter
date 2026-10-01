import { NextResponse } from "next/server";

import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { toErrorResponse } from "@/lib/socialcrawl/errors";
import { createUnfollowerTrackerService } from "@/lib/unfollower-tracker/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ snapshotId: string }> }) {
  try {
    const { snapshotId } = await params;
    const identity = await getOrCreateBillingIdentity(request, getBillingStore());
    const service = createUnfollowerTrackerService();
    const snapshot = await service.continueSnapshot(snapshotId, identity.subjectId);
    const response = NextResponse.json(
      await service.publicSnapshot(snapshot.id, identity.subjectId),
      { headers: NO_STORE_HEADERS },
    );
    const cookie = billingCookieHeader(identity);
    if (cookie) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch (error) {
    const result = toErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { ...NO_STORE_HEADERS, ...result.headers } });
  }
}
