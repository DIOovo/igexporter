import "server-only";

export function weeklyTrackingConfigured(environment = process.env) {
  return environment.WEEKLY_TRACKING_ENABLED === "true"
    && Boolean(environment.WEEKLY_TRACKING_CRON_SECRET?.trim())
    && Boolean(environment.BILLING_IDENTITY_HMAC_SECRET?.trim())
    && Boolean(environment.RESEND_API_KEY?.trim())
    && Boolean(environment.WEEKLY_TRACKING_FROM_EMAIL?.trim());
}
