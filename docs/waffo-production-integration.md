# Waffo Production integration

Waffo proves that a payment or subscription event occurred. IG Follower Exporter's Supabase database is the application source of truth for orders, subscription state, row grants, adjustments, and usage. A browser redirect, query string, local storage value, or unsigned client request can never grant allowance.

## Production plans

| Checkout plan | Product environment variable | Billing | Durable allowance |
| --- | --- | --- | --- |
| `starter` | `WAFFO_PRODUCT_ID_19` | One time | 3,000 follower rows |
| `scale` | `WAFFO_PRODUCT_ID_39` | One time | 8,000 follower rows |
| `subscription` | `WAFFO_PRODUCT_ID_SUBSCRIPTION_29` | Legacy monthly | 8,000 follower rows per billing period; retained for existing subscribers only |
| `pro_49` | `WAFFO_PRODUCT_ID_PRO_49` | Monthly | 25,000 follower rows per billing period; the public Pro plan |
| `tracking_weekly` | `WAFFO_PRODUCT_ID_TRACKING_WEEKLY` | Weekly | 4,000 active monitored followers |
| `tracking_pro` | `WAFFO_PRODUCT_ID_TRACKING_PRO` | Monthly | 5,000 active monitored followers |
| `tracking_plus` | `WAFFO_PRODUCT_ID_TRACKING_PLUS` | Monthly | 10,000 active monitored followers |
| `tracking_yearly` | `WAFFO_PRODUCT_ID_TRACKING_YEARLY` | Yearly | 5,000 active monitored followers |

The browser submits only the internal plan key. Product ID, currency, billing type, row allowance, checkout metadata, and success URL are selected on the server. Production rejects the optional local `test` plan.

## Required Production environment

```env
SITE_URL=https://igfollowerexporter.com

SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=

WAFFO_ENVIRONMENT=prod
WAFFO_MERCHANT_ID=
WAFFO_STORE_ID=
WAFFO_PRIVATE_KEY=
WAFFO_PRODUCT_ID_19=
WAFFO_PRODUCT_ID_39=
WAFFO_PRODUCT_ID_SUBSCRIPTION_29=
WAFFO_PRODUCT_ID_PRO_49=
WAFFO_PRODUCT_ID_TRACKING_WEEKLY=
WAFFO_PRODUCT_ID_TRACKING_PRO=
WAFFO_PRODUCT_ID_TRACKING_PLUS=
WAFFO_PRODUCT_ID_TRACKING_YEARLY=
```

Tracking checkout buttons remain unavailable until the four corresponding real Product IDs are created in Waffo and configured. Never substitute invented or placeholder IDs.

`WAFFO_MERCHANT_ID` must be the Production Merchant ID (`MER_...`). `WAFFO_STORE_ID` must be the separate Production Store ID (`STO_...`) expected in signed webhook events. They cannot be swapped. The credential, both identifiers, and all Product IDs must belong to the same Waffo Production environment. The Legacy and public Pro Product IDs must be distinct. `WAFFO_ENVIRONMENT=prod` is an explicit fail-closed application marker; it cannot convert a TEST credential into a Production credential.

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `WAFFO_MERCHANT_ID`, `WAFFO_STORE_ID`, and `WAFFO_PRIVATE_KEY` are server-only. The Supabase service-role key bypasses Row Level Security and must never be exposed in a `NEXT_PUBLIC_` variable, client component, browser storage, response, analytics event, or log. No `DATABASE_URL` is required by this implementation.

Any Waffo, Supabase, `SITE_URL`, or public Turnstile environment change requires a Vercel redeploy. Public `NEXT_PUBLIC_*` values are fixed at build time.

## Database prerequisite

Apply the repository migrations in order to the exact Supabase project referenced above before enabling checkout, webhooks, billing status, or exports. The new Pro plan requires:

```text
supabase/migrations/013_pro_49.sql
```

Apply and validate it in TEST/preview first, then apply the same reviewed file to Production through the Supabase Dashboard SQL Editor or the normal CLI migration workflow. Never run a destructive database reset against a shared or Production project. See [deployment.md](./deployment.md#3-supabase-durable-billing-database) for the object and read-only validation checklist.

## Checkout and anonymous billing identity

- Checkout creation: `POST /api/checkout`
- Success return: `/payment/success`
- Cancel page: `/payment/cancel`
- Status polling: `GET /api/billing/status`

The server generates a random billing subject, persists it, and returns it only in the `igexporter_billing_subject` `HttpOnly`, `SameSite=Lax` cookie (`Secure` in Production). Before calling Waffo, it persists a pending checkout reference and sends that opaque reference in server-generated order metadata. The webhook resolves the reference back to the billing subject; browser-supplied email or identifiers are not trusted as authorization.

This anonymous identity avoids adding a login system, but it is device/browser scoped. Clearing all site cookies loses the local binding to paid allowance, and a new browser receives a new Free subject. The database does not lose the original purchase. Treat support-assisted recovery and stronger Free-plan anti-abuse as known operational boundaries rather than trusting `localStorage` or weakening the cookie.

The installed SDK supports `successUrl`, which is derived from `SITE_URL`. Its checkout type does not expose a `cancelUrl`, so configure a cancel return in the Waffo Production Console if that control is available.

## Waffo Dashboard webhook

Create the destination manually:

```text
URL: https://igfollowerexporter.com/api/webhooks/waffo
Environment: Production
Payload mode: Raw payload
Method: POST
```

Subscribe to:

- `order.completed`
- `subscription.activated`
- `subscription.payment_succeeded`
- `subscription.renewed`
- `subscription.recovered`
- `subscription.plan_changed`
- `subscription.plan_change_scheduled`
- `subscription.plan_change_failed`
- `subscription.canceling`
- `subscription.uncanceled`
- `subscription.canceled`
- `subscription.past_due`
- `refund.succeeded`
- `refund.failed`

The endpoint reads `request.text()` and verifies the exact raw bytes and `X-Waffo-Signature` with `@waffo/pancake-ts` before any database write. It rejects an event whose signed mode differs from `WAFFO_ENVIRONMENT` or whose signed Store ID differs from `WAFFO_STORE_ID`. Do not place a JSON-transforming proxy or workflow in front of the endpoint.

## Durable fulfillment and idempotency

Every accepted event has two independent idempotency boundaries:

1. `payment_events` enforces `UNIQUE(provider, provider_event_id)`, so replaying one delivery cannot re-run fulfillment.
2. Orders and grants use provider/business uniqueness. A one-time grant is keyed to its Waffo order; a subscription grant is keyed to the subscription billing period. Different deliveries describing the same business purchase cannot duplicate allowance.

Grants and refund adjustments are insert-only. Fulfillment never resets a mutable remaining-row counter, so replay cannot refill already-used allowance. Processing failures remain durable and retryable; the raw Waffo body, credentials, card data, and buyer details are not stored as the normalized audit payload.

### One-time products

A verified, completed, successfully paid `order.completed` event grants exactly 3,000 rows for Starter or 8,000 rows for Advanced. Unknown products, untrusted checkout references, wrong modes, mismatched currency, or incomplete payments grant nothing.

### Pro Monthly

- `subscription.activated` and `subscription.payment_succeeded` require a successful payment and valid billing period before an 8,000-row period grant is inserted.
- One billing period can grant only once, even if Waffo retries or emits multiple deliveries.
- `subscription.canceling` keeps the current period and marks cancellation at period end.
- `subscription.uncanceled` restores the active state.
- `subscription.canceled` stops future grants without deleting history.
- `subscription.past_due` records the conservative state and does not create a phantom renewal grant.

Every newly created export job reserves and consumes row allowance. Downloading the same completed CSV again during its 24-hour availability window does not create a new export job or consume rows again. After that window, a new export consumes allowance normally.

### Refunds

The installed SDK exposes verified `refund.succeeded` and `refund.failed` events. A successful one-time refund adds an idempotent negative adjustment linked to the original order; it does not delete grants or usage history. A failed refund is recorded but does not revoke allowance. Refund operations themselves remain a manual Waffo/support action unless a separate refund-initiation workflow is explicitly built.

## Export usage enforcement

`POST /api/instagram/export` determines allowance from the server-side billing subject and database. The database atomically reserves at most the rows available before SocialCrawl is called. The CSV is capped to that reservation, actual returned follower rows are committed, unused reserved rows are released, and an upstream failure releases the reservation. Concurrent exports cannot both spend the same rows.

The existing SocialCrawl cursor, `has_more`, `maxPages`, and request-time-budget rules still apply. A paid balance is a maximum allowance, not a promise that all rows can be returned in one request.

## Success page boundary

`/payment/success` only polls `GET /api/billing/status` for a finite period and displays processing or available allowance. It does not insert an order, grant rows, mark a payment paid, or trust return-URL parameters. If the webhook is delayed, the page continues to say that the purchase is being confirmed rather than faking success.

## Manual Production readiness checklist

1. Apply and validate `supabase/migrations/001_payment_loop.sql` in the Production Supabase project.
2. Add all server-only database and Waffo variables to Vercel Production; add the exact Production `SITE_URL`.
3. Confirm Merchant ID is `MER_...`, Store ID is `STO_...`, and every identifier, credential, and Product ID belongs to Production.
4. Redeploy Vercel after environment changes.
5. Configure the exact Production webhook URL, Production environment, Raw payload mode, and event list above in Waffo Dashboard.
6. Verify the public origin cannot bypass Cloudflare protections and `/api/*` is never cached.
7. Complete TEST-mode checkout, webhook replay, subscription lifecycle, refund-event, usage, and failure-path checks first.
8. Perform a real Production payment only as a separately authorized launch test; this repository task does not create an order or charge a card.

Production is blocked until the migration, Vercel environment, Waffo Dashboard destination, and controlled end-to-end launch test are completed manually.
