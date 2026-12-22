import "server-only";

import { NextResponse } from "next/server";

import { resolvePublicTurnstileConfig } from "@/lib/client/turnstile-config";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function runtimeEnvironmentValue(name: string): string | undefined {
  // Dynamic lookup is intentional: NEXT_PUBLIC values referenced statically in
  // client code are frozen during next build, while this route must read the
  // environment attached to the server handling this request.
  return process.env[name];
}

export async function GET() {
  const config = resolvePublicTurnstileConfig({
    selector: runtimeEnvironmentValue("NEXT_PUBLIC_TURNSTILE_ENVIRONMENT"),
    testSiteKey: runtimeEnvironmentValue("NEXT_PUBLIC_TURNSTILE_SITE_KEY_TEST"),
    prodSiteKey: runtimeEnvironmentValue("NEXT_PUBLIC_TURNSTILE_SITE_KEY_PROD"),
    legacySiteKey: runtimeEnvironmentValue("NEXT_PUBLIC_TURNSTILE_SITE_KEY"),
  });

  if (!config.siteKey) {
    return NextResponse.json(
      { error: { code: "TURNSTILE_NOT_CONFIGURED" } },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { siteKey: config.siteKey },
    { headers: NO_STORE_HEADERS },
  );
}
