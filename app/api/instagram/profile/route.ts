import { NextResponse } from "next/server";

import { getServerConfig } from "@/lib/config";
import { InvalidInstagramHandleError } from "@/lib/instagram/normalize-handle";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { fetchInstagramProfile } from "@/lib/instagram/profile";
import { AppError, toErrorResponse } from "@/lib/socialcrawl/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const handle = typeof body === "object" && body !== null && "handle" in body
      ? (body as { handle: unknown }).handle
      : undefined;
    const { apiKey, maxPages } = getServerConfig();
    const result = await fetchInstagramProfile(handle, apiKey, maxPages);
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    const normalizedError = error instanceof InvalidInstagramHandleError
      ? new AppError("INVALID_USERNAME", 400, { cause: error })
      : error;
    const response = toErrorResponse(normalizedError);
    return NextResponse.json(response.body, {
      status: response.status,
      headers: { ...NO_STORE_HEADERS, ...response.headers },
    });
  }
}
