import { createHash, timingSafeEqual } from "node:crypto";

import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { runWeeklyTrackingCheck } from "@/lib/unfollower-tracker/weekly";
import { weeklyTrackingConfigured } from "@/lib/unfollower-tracker/weekly-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export async function POST(request: Request) {
  if (!weeklyTrackingConfigured()) return new Response(null, { status: 404, headers: NO_STORE_HEADERS });
  const supplied = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${process.env.WEEKLY_TRACKING_CRON_SECRET?.trim()}`;
  if (!timingSafeEqual(digest(supplied), digest(expected))) {
    return new Response(null, { status: 401, headers: NO_STORE_HEADERS });
  }
  try {
    return Response.json({ status: await runWeeklyTrackingCheck() }, { headers: NO_STORE_HEADERS });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers: NO_STORE_HEADERS });
  }
}
