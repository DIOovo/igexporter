# Weekly Tracking pilot

Weekly checks are opt-in for paid Tracking customers after they create an authorized, complete snapshot in Unfollower Tracker. Each customer can schedule one public profile. The first check becomes due seven days after opt-in. Restoring access with the purchase email after the pilot is enabled makes that verified address available for notices without copying it into the application database.

The worker advances one due check per invocation and resumes its existing snapshot in bounded batches. It checks Tracking capacity and access before collecting data. Only an authorized comparison between complete snapshots can send an email. Stopping the target or turning off weekly checks removes its schedule.

## Enable

1. Apply [migration 025](../supabase/migrations/025_weekly_tracking_checks.sql) after the existing Tracking migration. It does not create production schedules or send mail.
2. Configure `RESEND_API_KEY` and `WEEKLY_TRACKING_FROM_EMAIL` with a verified sender. Configure a unique `WEEKLY_TRACKING_CRON_SECRET` as a server secret. The existing `SITE_URL` and billing email HMAC secret are also required.
3. Configure Supabase Cron and `pg_net`. Add the same cron secret in Vault as `weekly_tracking_cron_secret`. After the route is deployed, schedule the following SQL once. Replace the origin if using a staging deployment.

```sql
select cron.schedule(
  'weekly-tracking-pilot',
  '* * * * *',
  $job$
  select net.http_post(
    url := 'https://igfollowerexporter.com/api/internal/weekly-tracking',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'weekly_tracking_cron_secret'
      )
    ),
    timeout_milliseconds := 60000
  );
  $job$
);
```

4. Set `WEEKLY_TRACKING_ENABLED=true` and deploy the configuration. Restore access with a paid Tracking purchase email, complete a snapshot, then turn on weekly checks in the result area.

[Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) · [Supabase scheduling with Vault and pg_net](https://supabase.com/docs/guides/functions/schedule-functions) · [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)

## Pause

Unschedule the worker with `select cron.unschedule('weekly-tracking-pilot');` and disable `WEEKLY_TRACKING_ENABLED`. This preserves existing snapshots and opt-ins. No payment or Export plan settings need to change.
