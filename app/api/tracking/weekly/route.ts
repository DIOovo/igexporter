import { readBillingSubjectId } from "@/lib/billing/identity";
import { getBillingStore } from "@/lib/billing/store";
import { NO_STORE_HEADERS } from "@/lib/security/response-headers";
import { weeklyTrackingConfigured } from "@/lib/unfollower-tracker/weekly-config";
import { createWeeklyTrackingStore } from "@/lib/unfollower-tracker/weekly-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const messages = {
  verification_required: "Restore access using your purchase email, then try again.",
  paid_capacity_required: "Weekly checks require an active Tracking plan with enough monitoring capacity.",
  baseline_required: "Create a complete follower snapshot for this profile first.",
  already_enabled: "Turn off weekly checks for your current profile before choosing another.",
};

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: NO_STORE_HEADERS });
}

async function subject(request: Request) {
  const id = readBillingSubjectId(request);
  return id ? getBillingStore().resolveCanonicalSubject(id) : null;
}

function sameOrigin(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  const forwardedProtocol = request.headers.get("x-forwarded-proto");
  const protocol = forwardedProtocol === "http" || forwardedProtocol === "https"
    ? `${forwardedProtocol}:` : url.protocol;
  return request.headers.get("origin") === `${protocol}//${host}`;
}

export async function GET(request: Request) {
  if (!weeklyTrackingConfigured()) return reply({ enabled: false, available: false });
  try {
    const id = await subject(request);
    if (!id) return reply({ enabled: false, canReceiveEmails: false, handle: null, available: true });
    return reply({ ...await createWeeklyTrackingStore().settings(id), available: true });
  } catch {
    return reply({ error: "Weekly checks are temporarily unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  if (!weeklyTrackingConfigured()) return reply({ error: "Weekly checks are temporarily unavailable." }, 503);
  if (!sameOrigin(request)) return reply({ error: "Invalid request origin." }, 403);

  try {
    const body = await request.json().catch(() => null);
    if (typeof body?.snapshotId !== "string" || !UUID.test(body.snapshotId)) {
      return reply({ error: "A valid follower snapshot is required." }, 400);
    }
    const id = await subject(request);
    if (!id) return reply({ error: messages.verification_required }, 403);
    const result = await createWeeklyTrackingStore().enable(id, body.snapshotId);
    if (result === "enabled") return reply({ enabled: true });
    return reply({ error: messages[result] }, result === "verification_required" ? 403 : 409);
  } catch {
    return reply({ error: "Could not enable weekly checks. Please try again." }, 503);
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return reply({ error: "Invalid request origin." }, 403);
  try {
    const id = await subject(request);
    if (id) await createWeeklyTrackingStore().disable(id);
    return reply({ enabled: false });
  } catch {
    return reply({ error: "Could not turn off weekly checks. Please try again." }, 503);
  }
}
