# Free Export switch

## Audit and scope

- Migration 017's `ensure_billing_subject` creates a subject and an idempotent 100-row Free grant. `getStatus`, identity resolution, checkout and several RPCs use it. Subject creation must remain unconditional.
- `reserve_export_rows` allocates existing grants under a subject lock; `settle_export_rows` settles actual delivered rows. Neither changes for this experiment.
- `create_export_job` already reserves in the same transaction as the daily IP counter and job insert. A zero reservation raises and rolls back the transaction. That error now returns `ALLOWANCE_EXHAUSTED` (403).
- The profile route previously called upstream without checking entitlement. When Free is disabled, it now checks canonical identity and available rows first. Following Viewer applies the same check before an uncached profile request; zero allowance cannot initiate following traversal or unlock shared cached rows. Already unlocked cached rows remain readable.
- Continue/cancel/download/settlement for existing jobs do not consult the flag. Paid checkout, payment fulfillment, Tracking entitlements and the Free three-jobs/IP/UTC-day rule are unchanged.

## Switch location

Supabase Dashboard → Table Editor → `public.site_feature_flags` → row `key = free_export_enabled` → edit `enabled` (boolean).

- `true` (default): eligible subjects receive their first and only 100-row Free grant (10 Export Credits).
- `false`: subjects still exist and can purchase, but no new Free grant is issued. Existing Free/paid balances are untouched.
- OFF-created subjects with no prior Free grant may claim once when ON returns. Canonical aliases remain excluded. Spent Free grants are not replenished.
- Missing/unreadable flag means OFF. A configuration failure cannot create a promotional grant; existing paid balances remain independent. A general database outage still prevents billing, as before.
- Anonymous/authenticated roles cannot read or modify the table or invoke the granting function. The service role has read/update access; there is no public settings-write API. `/api/site-features` exposes only the non-sensitive boolean for presentation.

## Runtime/cache behavior

Root layout uses Next.js `connection()` to opt into request rendering. The flag is deduplicated within a render via React cache, fetched with `no-store` and a three-second timeout. No persistent ISR/Data Cache stores the flag. Builds do not read production storage.

Each foreground browser checks the small read-only feature endpoint every 30 seconds and on returning to the tab. Only a changed value triggers a router refresh, updating cards, FAQ, metadata and JSON-LD together. Existing client tool state is preserved. New API requests always enforce the current database grant rule, including while a browser still shows the previous state.

Cloudflare must bypass cache for `/api/*` (including `/api/site-features`) and honor the dynamic HTML's private/no-store headers. Disable any Cache Everything rule that overrides those headers for these pages. A suspended/offline browser updates on returning online/foreground; 30 seconds is a normal foreground refresh interval, not an offline guarantee.

Tracking Free remains visible because this switch controls only Export. Existing balances remain visible even with the promotion disabled. H1, canonical URLs and routes stay unchanged; Free-specific metadata/FAQ/Offer are conditional.

## Analytics and known measurement limit

Best-effort Plausible events: `pricing_view`, `pricing_plan_click`, `checkout_start`, with only `free_export_enabled` (`on`/`off`) and, for purchase events, the public plan key. PVUV receives the same experiment events. No email, handle, cookie, order/payment ID or payment details are sent. Events are dropped if Plausible is unavailable and never block checkout. A flag transition on the pricing page can produce a new `pricing_view` exposure event; it is not a unique-visitor count.

The existing self-hosted Plausible installation is a pageview script; custom-event support/global `window.plausible` must be confirmed by its administrator. This change does not claim event delivery is verified. Payment success is deliberately **not** inferred from a return URL or browser event. There is currently no durable ON/OFF exposure association or server-side Plausible conversion outbox. Minimal follow-up for reliable conversion attribution: save the server-read experiment state on the checkout reference and emit a deduplicated conversion after verified fulfillment, with no personal identifiers in the analytics payload. Until that is approved, use trusted processed payment/order records for total purchases, and do not claim individual ON/OFF conversion attribution is complete.

## Local verification

- `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check`.
- `tests/free-export-flag-postgres.test.ts` applies the complete migration chain in isolated PGlite PostgreSQL and checks grants, reservations, roles, aliases, fail-closed configuration and toggles.
- `node docker/billing-test/verify-free-export-flag.mjs` creates network-isolated PostgreSQL 17 with no host ports/volumes, applies 001–018, and exercises 16 independent concurrent sessions. It removes only its own disposable container afterward.
- All provider/payment calls in application tests are mocks. No production database or real checkout is used.

Verified locally on 2026-10-13: 79 test files / 665 tests passed; typecheck and production build passed; lint passed with zero errors and one pre-existing internal-navigation warning in `components/follower-tracker.tsx:385`; `git diff --check` passed. Docker concurrency verification passed. A running production build against a loopback-only configuration fixture returned consistent ON → OFF → ON HTML and JSON-LD for `/`, `/pricing` and `/following-viewer`, each with `no-store` and one configuration read per request. This was an HTTP/render verification, not a live production or browser analytics test.

## Manual rollout order (not executed)

1. Review this diff and backup the database using the established production process.
2. Reconcile production migration history with actual schema. In particular verify the manually applied 017 definition and 100-row behavior. **Do not run `supabase db push` across the historical chain.**
3. Execute only reviewed `018_free_export_feature_flag.sql` once in production SQL Editor after prerequisites are confirmed. It defaults ON and changes no existing grant data.
4. Deploy this application version. Keep the flag ON until the UI/API update is verified. Old app versions will not hide Free copy when the new DB flag is OFF.
5. Confirm CDN bypass/private caching, `/api/site-features`, Free cards/FAQ/schema ON, and existing paid/legacy balances. Then toggle OFF in Table Editor; verify a fresh browser has zero Free rows and receives 403 before profile lookup, while old Free/paid subjects continue using their balances. Avoid real exports unless deliberately authorized.
6. Enable/verify Plausible custom goals separately before interpreting funnel metrics. Reliable payment experiment attribution remains the explicitly documented follow-up above.

## Rollback

Set `enabled=true` to restore free acquisition without deployment. Do not delete or update historical grants or balances. Leave migration 018 in place. If reverting application code, set ON first so older cached/UI copy stays consistent with database behavior. Never restore unconditional historical grant functions while intending to keep OFF. Any free grants legitimately issued during an ON interval remain valid afterward.
