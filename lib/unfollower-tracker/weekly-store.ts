import "server-only";

import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

import { BillingConfigurationError } from "@/lib/billing/store";

export interface WeeklyCheck {
  id: string;
  customer_id: string;
  subject_id: string;
  username: string;
  instagram_user_id: string;
  snapshot_id: string | null;
  lease_token: string;
  email_attempted_at: string | null;
  failures: number;
}

type Progress = Partial<{
  next_run_at: string;
  lease_token: null;
  lease_expires_at: null;
  snapshot_id: null;
  email_attempted_at: string | null;
  failures: number;
}>;

export type WeeklyEnrollment =
  | "enabled"
  | "verification_required"
  | "paid_capacity_required"
  | "baseline_required"
  | "already_enabled";

export function createWeeklyTrackingStore() {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new BillingConfigurationError();
  const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  async function customer(subjectId: string) {
    const { data, error } = await admin.from("billing_customers")
      .select("id").eq("canonical_subject_id", subjectId).maybeSingle();
    if (error) throw new Error("Could not read the weekly Tracking customer.");
    return data?.id as string | undefined;
  }

  async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw new Error("Could not update weekly Tracking.");
    return data as T;
  }

  return {
    async rememberVerifiedRecipient(subjectId: string, authUserId: string) {
      const customerId = await customer(subjectId);
      if (!customerId) return;
      const status = await rpc<{ capacity_limit: number }>("tracking_entitlement_status", { p_subject_id: subjectId });
      if (status.capacity_limit <= 0) return;
      const { error } = await admin.from("weekly_tracking_recipients").upsert({
        customer_id: customerId, auth_user_id: authUserId,
      });
      if (error) throw new Error("Could not save the verified Tracking recipient.");
    },

    async settings(subjectId: string) {
      const customerId = await customer(subjectId);
      if (!customerId) return { canReceiveEmails: false, enabled: false, handle: null };
      const { data, error } = await admin.from("weekly_tracking_recipients")
        .select("weekly_tracking_checks(unfollower_targets(username))")
        .eq("customer_id", customerId).maybeSingle();
      if (error) throw new Error("Could not read weekly Tracking settings.");
      type ScheduledTarget = { unfollower_targets: { username: string } | null };
      const embedded = data?.weekly_tracking_checks as unknown as ScheduledTarget | ScheduledTarget[] | null;
      const relation = Array.isArray(embedded) ? embedded[0] : embedded;
      return {
        canReceiveEmails: Boolean(data),
        enabled: Boolean(relation),
        handle: relation?.unfollower_targets?.username ?? null,
      };
    },

    enable(subjectId: string, snapshotId: string) {
      return rpc<WeeklyEnrollment>("enable_weekly_tracking_check", {
        p_subject_id: subjectId, p_snapshot_id: snapshotId,
      });
    },

    async disable(subjectId: string) {
      const customerId = await customer(subjectId);
      if (!customerId) return;
      const { error } = await admin.from("weekly_tracking_checks").delete().eq("customer_id", customerId);
      if (error) throw new Error("Could not disable weekly Tracking.");
    },

    claim() {
      return rpc<WeeklyCheck | null>("claim_weekly_tracking_check");
    },

    allowed(check: WeeklyCheck) {
      return rpc<boolean>("weekly_tracking_check_can_run", {
        p_check_id: check.id, p_lease_token: check.lease_token,
      });
    },

    start(check: WeeklyCheck, profile: {
      instagramUserId: string;
      username: string;
      displayName?: string | null;
      avatarUrl?: string | null;
      followersCount: number;
    }, maxRows: number, maxPages: number) {
      return rpc<string | null>("start_weekly_tracking_snapshot", {
        p_check_id: check.id,
        p_lease_token: check.lease_token,
        p_snapshot_id: randomUUID(),
        p_instagram_user_id: profile.instagramUserId,
        p_username: profile.username,
        p_display_name: profile.displayName ?? null,
        p_avatar_url: profile.avatarUrl ?? null,
        p_follower_count: profile.followersCount,
        p_max_rows: maxRows,
        p_max_pages: maxPages,
      });
    },

    async update(check: WeeklyCheck, progress: Progress) {
      const { data, error } = await admin.from("weekly_tracking_checks")
        .update(progress).eq("id", check.id).eq("lease_token", check.lease_token)
        .gt("lease_expires_at", new Date().toISOString()).select("id").maybeSingle();
      if (error) throw new Error("Could not checkpoint weekly Tracking.");
      return Boolean(data);
    },

    async recipient(customerId: string) {
      const { data, error } = await admin.from("weekly_tracking_recipients")
        .select("auth_user_id,billing_customers(email_identity_hmac)")
        .eq("customer_id", customerId).maybeSingle();
      if (error) throw new Error("Could not read the weekly Tracking recipient.");
      if (!data) return null;
      const linked = data.billing_customers as unknown as { email_identity_hmac: string } | null;
      if (!linked) return null;
      const result = await admin.auth.admin.getUserById(data.auth_user_id);
      if (result.error) throw new Error("Could not confirm the Tracking recipient.");
      const user = result.data.user;
      if (!user?.email || !user.email_confirmed_at) return null;
      return { email: user.email, emailIdentityHmac: linked.email_identity_hmac };
    },
  };
}

export type WeeklyTrackingStore = ReturnType<typeof createWeeklyTrackingStore>;
