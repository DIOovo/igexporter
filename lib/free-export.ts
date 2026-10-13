import "server-only";

import { createClient } from "@supabase/supabase-js";
import { cache } from "react";

// Request-scoped deduplication only: no persistent Next.js/ISR cache.
export const getFreeExportEnabled = cache(async (): Promise<boolean> => {
  // Builds must not contact production storage. The root layout renders per request.
  if (process.env.NEXT_PHASE === "phase-production-build") return false;
  try {
    const url = process.env.SUPABASE_URL?.trim();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!url || !key) return false;
    const admin = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(input, {
        ...init, cache: "no-store", signal: AbortSignal.timeout(3_000),
      }) },
    });
    const { data, error } = await admin.from("site_feature_flags")
      .select("enabled").eq("key", "free_export_enabled").maybeSingle();
    return !error && data?.enabled === true;
  } catch {
    return false;
  }
});
