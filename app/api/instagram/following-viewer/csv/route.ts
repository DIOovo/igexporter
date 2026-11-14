import { randomUUID } from "node:crypto";
import { reportAction } from "@/lib/pvuv/server";
import { billingCookieHeader, getOrCreateBillingIdentity } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { generateFollowingViewerCsv } from "@/lib/following-viewer/csv";
import { getFollowingViewerService } from "@/lib/following-viewer/runtime";
import { normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { toErrorResponse } from "@/lib/socialcrawl/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const handle = normalizeInstagramHandle(url.searchParams.get("handle"));
    const billing = getBillingStore();
    const identity = await getOrCreateBillingIdentity(request, billing);
    const rows = await getFollowingViewerService().csvRows(handle, identity.subjectId);
    const headers = new Headers({
      ...NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${handle.replace(/[^A-Za-z0-9._-]/g, "_")}-following.csv"`,
    });
    const cookie = billingCookieHeader(identity);
    if (cookie) headers.append("Set-Cookie", cookie);
    const csv = generateFollowingViewerCsv(rows);
    await reportAction(request, "following_viewer_csv_download", randomUUID(), identity.subjectId);
    return new Response(csv, { headers });
  } catch (error) {
    const response = toErrorResponse(error);
    return Response.json(response.body, {
      status: response.status,
      headers: { ...NO_STORE_HEADERS, ...response.headers },
    });
  }
}
