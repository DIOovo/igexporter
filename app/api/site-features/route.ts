import { NextResponse } from "next/server";
import { getFreeExportEnabled } from "@/lib/free-export";
import { getFreeTrackingEnabled } from "@/lib/free-tracking";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";

export const dynamic = "force-dynamic";

// Public read-only presentation flags; authorization remains in database RPCs.
export async function GET() {
  const [freeExportEnabled, freeTrackingEnabled] = await Promise.all([
    getFreeExportEnabled(),
    getFreeTrackingEnabled(),
  ]);
  return NextResponse.json({ freeExportEnabled, freeTrackingEnabled }, { headers: NO_STORE_HEADERS });
}
