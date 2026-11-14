import { NextResponse } from "next/server";
import { readBillingSubjectId } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { subjectId } from "@/lib/pvuv/server";
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "INVALID_ORIGIN" }, { status: 403, headers: NO_STORE_HEADERS });
  try {
    const id = readBillingSubjectId(request);
    if (!id) return NextResponse.json({ userId: null }, { headers: NO_STORE_HEADERS });
    const canonical = await getBillingStore().resolveCanonicalSubject(id);
    return NextResponse.json({ userId: subjectId(canonical) }, { headers: NO_STORE_HEADERS });
  } catch { return NextResponse.json({ error: "UNAVAILABLE" }, { status: 503, headers: NO_STORE_HEADERS }); }
}
