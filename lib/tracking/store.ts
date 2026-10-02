import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { BillingConfigurationError } from "@/lib/billing/store";
import { isTrackingPaidPlan, trackingPlans, type TrackingPaidPlan } from "@/lib/pricing";
import type { StoredTrackingSubscription, TrackingStatus } from "@/lib/tracking/types";

type Admin = SupabaseClient;

function adminClient(environment: NodeJS.ProcessEnv = process.env): Admin {
  const url = environment.SUPABASE_URL?.trim();
  const key = environment.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new BillingConfigurationError();
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function fail(error: { message: string } | null, message: string): void {
  if (error) throw new Error(message);
}

export class SupabaseTrackingStore {
  constructor(private readonly admin: Admin = adminClient()) {}

  async getStatus(subjectId: string): Promise<TrackingStatus> {
    const result = await this.admin.rpc("tracking_entitlement_status", { p_subject_id: subjectId });
    fail(result.error, "Tracking status could not be loaded.");
    const row = (Array.isArray(result.data) ? result.data[0] : result.data) as Record<string, unknown> | null;
    if (!row) throw new Error("Tracking status returned no result.");
    return {
      plan: isTrackingPaidPlan(row.plan) ? row.plan : "tracking_free",
      status: row.status === "active" || row.status === "canceling" || row.status === "canceled"
        || row.status === "past_due" || row.status === "expired" ? row.status : null,
      capacityLimit: typeof row.capacity_limit === "number" ? row.capacity_limit : 0,
      capacityUsed: typeof row.capacity_used === "number" ? row.capacity_used : 0,
      capacityOverage: row.capacity_overage === true,
      currentPeriodEnd: typeof row.current_period_end === "string" ? row.current_period_end : null,
    };
  }

  async syncEntitlement(input: {
    subjectId: string;
    plan: TrackingPaidPlan;
    status: "active" | "canceling" | "canceled" | "past_due";
    providerSubscriptionId: string;
    periodStart: string | null;
    periodEnd: string | null;
  }): Promise<"granted" | "existing"> {
    const definition = trackingPlans[input.plan];
    const result = await this.admin.rpc("grant_tracking_entitlement", {
      p_subject_id: input.subjectId,
      p_plan: input.plan,
      p_status: input.status,
      p_capacity_limit: definition.capacity,
      p_billing_period: definition.billing,
      p_source: "waffo",
      p_provider_entitlement_key: `subscription:${input.providerSubscriptionId}`,
      p_provider_subscription_id: input.providerSubscriptionId,
      p_period_start: input.periodStart,
      p_period_end: input.periodEnd,
    });
    fail(result.error, "Tracking entitlement could not be synchronized.");
    return result.data === true ? "granted" : "existing";
  }

  async reserveTargetCapacity(input: {
    subjectId: string;
    instagramUserId: string;
    username: string;
    displayName?: string;
    avatarUrl?: string;
    followersCount: number;
  }): Promise<void> {
    const result = await this.admin.rpc("reserve_tracking_target_capacity", {
      p_subject_id: input.subjectId,
      p_instagram_user_id: input.instagramUserId,
      p_username: input.username,
      p_display_name: input.displayName ?? null,
      p_avatar_url: input.avatarUrl ?? null,
      p_profile_follower_count: input.followersCount,
    });
    if (result.error?.message.includes("tracking capacity exceeded")) {
      throw new TrackingCapacityExceededError();
    }
    fail(result.error, "Tracking capacity could not be reserved.");
  }

  async syncSubscription(input: {
    providerSubscriptionId: string;
    subjectId: string;
    productKey: TrackingPaidPlan;
    status: "active" | "canceling" | "canceled" | "past_due";
    periodStart: string | null;
    periodEnd: string | null;
  }): Promise<void> {
    const row = {
      provider: "waffo",
      provider_subscription_id: input.providerSubscriptionId,
      billing_subject_id: input.subjectId,
      product_key: input.productKey,
      status: input.status,
      cancel_at_period_end: input.status === "canceling",
      ...(input.periodStart ? { current_period_start: input.periodStart } : {}),
      ...(input.periodEnd ? { current_period_end: input.periodEnd } : {}),
      updated_at: new Date().toISOString(),
    };
    const inserted = await this.admin.from("subscriptions").insert(row);
    if (!inserted.error) return;
    if (inserted.error.code !== "23505") throw new Error("Tracking subscription could not be persisted.");
    const updated = await this.admin.from("subscriptions").update(row)
      .eq("provider", "waffo").eq("provider_subscription_id", input.providerSubscriptionId)
      .eq("billing_subject_id", input.subjectId).select("id").maybeSingle();
    fail(updated.error, "Tracking subscription could not be persisted.");
    if (!updated.data) throw new Error("Tracking subscription identity conflict.");
  }

  async getWaffoSubscription(providerSubscriptionId: string): Promise<StoredTrackingSubscription | null> {
    const subscription = await this.admin.from("subscriptions")
      .select("billing_subject_id,product_key,status,current_period_start,current_period_end")
      .eq("provider", "waffo").eq("provider_subscription_id", providerSubscriptionId).maybeSingle();
    fail(subscription.error, "Tracking subscription could not be loaded.");
    if (!subscription.data || !isTrackingPaidPlan(subscription.data.product_key)) return null;
    const order = await this.admin.from("orders").select("id,billing_subject_id")
      .eq("provider", "waffo").eq("provider_order_id", providerSubscriptionId).maybeSingle();
    fail(order.error, "Tracking subscription order could not be loaded.");
    if (!order.data || order.data.billing_subject_id !== subscription.data.billing_subject_id) {
      throw new Error("Tracking subscription order identity conflict.");
    }
    return {
      providerSubscriptionId,
      subjectId: subscription.data.billing_subject_id,
      productKey: subscription.data.product_key,
      status: subscription.data.status as StoredTrackingSubscription["status"],
      periodStart: subscription.data.current_period_start ?? null,
      periodEnd: subscription.data.current_period_end ?? null,
      orderId: order.data.id,
    };
  }

  async stopByHandle(subjectId: string, handle: string): Promise<boolean> {
    const target = await this.admin.from("unfollower_targets").select("id")
      .eq("username_normalized", handle.toLowerCase()).maybeSingle();
    fail(target.error, "Tracking target could not be loaded.");
    if (!target.data) return false;
    const result = await this.admin.rpc("stop_tracking_target", {
      p_subject_id: subjectId,
      p_target_id: target.data.id,
    });
    fail(result.error, "Tracking target could not be stopped.");
    return result.data === true;
  }
}

export type TrackingStore = Pick<SupabaseTrackingStore,
  "getStatus" | "reserveTargetCapacity" | "syncEntitlement" | "syncSubscription" | "getWaffoSubscription" | "stopByHandle"
>;

export class TrackingCapacityExceededError extends Error {
  constructor() {
    super("Tracking capacity exceeded.");
    this.name = "TrackingCapacityExceededError";
  }
}

export function getTrackingStore(): SupabaseTrackingStore {
  return new SupabaseTrackingStore();
}
