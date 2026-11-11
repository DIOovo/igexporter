# Free Export 200 and preview rollout

Apply only `supabase/migrations/020_free_export_200_rows.sql` manually in Supabase SQL Editor after reviewing the actual deployed 017–019 definitions. Do not run `supabase db push`: production migration registration may be incomplete.

020 replaces only `ensure_billing_subject(uuid)` and preserves its service-role permissions, canonical alias exclusion, feature flag and unique-grant conflict handling. New eligible subjects receive 200 shared Follower Export/Following Viewer rows (20 Export Credits). Historical 100/500 grants, used balances and paid grants are untouched. OFF-created subjects may first claim when enabled, but an existing grant never refills. `free_tracking_enabled` is unchanged.

Apply SQL first, then deploy the reviewed application. Verify ON/OFF with authorized test subjects. Rollback future issuance by restoring the 018 function definition; never update existing grants or balances. No production SQL or deployment has been executed by this change.

Preview uses GET `/api/instagram/export-jobs/[jobId]/preview`, canonical cookie identity, owned-job lookup, completed/partial status, positive rows and unexpired download lifetime. It reads at most 10 stored rows, returns only presentation fields with no-store headers, never fetches SocialCrawl and never reserves/settles allowance. A preview fetch error leaves CSV download intact.

Plausible reuses the optional global function with fail-open calls and no identifying properties. Existing terminal event guards continue to protect export_success; preview visibility is deduplicated per job during the current page session. Added export_preview_viewed, export_upgrade_click and checkout_opened. Checkout events are not purchase confirmations.

`purchase_success` is intentionally not emitted: the current browser success-page billing status can indicate an earlier paid entitlement, and no durable server-side Plausible deduplication/outbox exists. Correct purchase conversion reporting needs verified fulfillment plus durable event deduplication, which would require a separately approved payment instrumentation change. Confirm self-hosted Plausible custom-event support before relying on event delivery. No new analytics SDK is installed.
