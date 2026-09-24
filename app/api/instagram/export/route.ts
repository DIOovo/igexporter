// Compatibility alias for clients that still post to the legacy URL. Export
// creation must use the canonical resumable-job handler so entitlement checks,
// the Free daily IP limit, row reservation, and job insertion stay atomic.
export { POST } from "@/app/api/instagram/export-jobs/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
