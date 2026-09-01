import { NextResponse } from "next/server";

import { generateFollowersCsv } from "@/lib/csv/generate-followers-csv";
import { getServerConfig } from "@/lib/config";
import { fetchInstagramFollowers } from "@/lib/instagram/followers";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const rawHandle = typeof body === "object" && body !== null && "handle" in body
      ? (body as { handle: unknown }).handle
      : undefined;
    const handle = normalizeInstagramHandle(rawHandle);
    const { apiKey, maxPages } = getServerConfig();
    const result = await fetchInstagramFollowers(handle, maxPages, { apiKey });
    const csv = generateFollowersCsv(result.followers);
    const safeFilename = handle.replace(/[^A-Za-z0-9._-]/g, "_");

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeFilename}-followers.csv"`,
        "Cache-Control": "no-store",
        "X-Export-Pages": String(result.pagesFetched),
        "X-Export-Followers": String(result.followers.length),
        "X-Export-Credits": String(result.creditsUsed),
        "X-Export-Partial": String(result.partial),
        "X-Export-Stop-Reason": result.stopReason,
        "X-Export-Page-Sizes": result.pageSizes.join(","),
      },
    });
  } catch (error) {
    const normalizedError = error instanceof InvalidInstagramHandleError
      ? new AppError("INVALID_USERNAME", 400, { cause: error })
      : error;
    const response = toErrorResponse(normalizedError);
    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "Cache-Control": "no-store", ...response.headers },
    });
  }
}
