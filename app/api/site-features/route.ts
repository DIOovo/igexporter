import { NextResponse } from "next/server";
import { getFreeExportEnabled } from "@/lib/free-export";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";

export const dynamic = "force-dynamic";

// Public read-only presentation flag; authorization remains in database RPCs.
export async function GET() {
  return NextResponse.json({ freeExportEnabled: await getFreeExportEnabled() }, { headers: NO_STORE_HEADERS });
}
