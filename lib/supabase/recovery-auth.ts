import "server-only";

import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";

export class RecoveryAuthConfigurationError extends Error {
  constructor() {
    super("Billing recovery authentication is not configured.");
    this.name = "RecoveryAuthConfigurationError";
  }
}

export function createRecoveryAuthClient(request: NextRequest, response: NextResponse) {
  const url = process.env.SUPABASE_URL?.trim();
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) throw new RecoveryAuthConfigurationError();

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options as CookieOptions);
        }
        for (const [name, value] of Object.entries(headers)) {
          response.headers.set(name, value);
        }
      },
    },
  });
}
