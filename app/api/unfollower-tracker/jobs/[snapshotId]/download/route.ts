import { reportAction } from "@/lib/pvuv/server";
import { NextResponse } from "next/server";

import { getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";
import { createUnfollowerTrackerService, generateUnfollowerCsv } from "@/lib/unfollower-tracker/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ snapshotId: string }> }) {
  try {
    const { snapshotId } = await params;
    const identity = await getOrCreateBillingIdentity(request, getBillingStore());
    const result = await createUnfollowerTrackerService().publicSnapshot(snapshotId, identity.subjectId);
    if (result.state === "ACCESS_REQUIRED") throw new AppError("UNFOLLOWER_ACCESS_DENIED", 403);
    if (result.state !== "RESULT_READY" || !result.csvAvailable) {
      throw new AppError("EXPORT_JOB_NOT_DOWNLOADABLE", 409);
    }
    await reportAction(request, "unfollower_csv_download", snapshotId, identity.subjectId, { product_line: "tracking" });
    return new Response(generateUnfollowerCsv(result.unfollowers), {
      headers: {
        ...NO_STORE_HEADERS,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.handle}-unfollowers.csv"`,
      },
    });
  } catch (error) {
    const result = toErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status, headers: { ...NO_STORE_HEADERS, ...result.headers } });
  }
}
