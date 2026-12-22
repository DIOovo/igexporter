# Waffo TEST integration

Use this checklist to validate the complete payment loop without charging a real card. TEST and Production must use separate Waffo credentials, Product IDs, webhook destinations, and preferably separate Supabase projects.

## Required TEST environment

Configure these values in `.env.local` for local development or in a dedicated Cloudflare Worker preview environment. Never commit their values.

```env
SITE_URL=http://localhost:3000

SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=

WAFFO_ENVIRONMENT=test
WAFFO_MERCHANT_ID=
WAFFO_STORE_ID=
WAFFO_PRIVATE_KEY=
WAFFO_PRODUCT_ID_19=
WAFFO_PRODUCT_ID_39=
WAFFO_PRODUCT_ID_SUBSCRIPTION_29=

# Optional checkout-connectivity product; it never grants a paid plan.
WAFFO_PRODUCT_ID_test=
```

Use only values from the Waffo TEST Dashboard. `WAFFO_MERCHANT_ID` must be `MER_...`; the separate `WAFFO_STORE_ID` must be `STO_...`. They cannot be swapped. `WAFFO_ENVIRONMENT=test` is an explicit application marker; it cannot turn Production credentials into TEST credentials.

All Supabase and Waffo values above are server-only. Do not use a `NEXT_PUBLIC_` prefix, expose them to the browser, print them, or include them in analytics. Restart the local server or redeploy the Preview deployment after changing environment variables.

## TEST database setup

Create or select a non-production Supabase project and apply:

```text
supabase/migrations/001_payment_loop.sql
```

Use the Supabase Dashboard SQL Editor or the normal CLI migration workflow for the verified TEST project. The migration is additive; do not use `supabase db reset` against a shared environment. Put that project's URL and service-role key in the TEST environment only. The integration does not require `DATABASE_URL`.

The application will not have an operational payment loop until this migration and both Supabase variables are present. See [deployment.md](./deployment.md#3-supabase-durable-billing-database) for read-only validation queries.

## TEST products

Create TEST equivalents of the public plans and place their Product IDs in the normal plan variables:

- `WAFFO_PRODUCT_ID_19` for Starter / 3,000 rows
- `WAFFO_PRODUCT_ID_39` for Advanced / 8,000 rows
- `WAFFO_PRODUCT_ID_SUBSCRIPTION_29` for Pro Monthly / 8,000 rows per paid period

The browser still sends only `starter`, `scale`, or `subscription`; all product and allowance mapping stays server-side.

`WAFFO_PRODUCT_ID_test` is an optional CNY checkout-connectivity fixture. Because `test` is not a paid catalog plan, its webhook intentionally grants no Starter, Advanced, or Pro allowance. Use the three real plan keys above when validating durable entitlement behavior.

## TEST webhook setup

For local testing, expose the local server through a trusted HTTPS tunnel. For Preview testing, use the stable HTTPS Preview hostname. Create a TEST destination in Waffo Dashboard:

```text
URL: https://YOUR-TEST-HOST/api/webhooks/waffo
Environment: TEST
Payload mode: Raw payload
Method: POST
```

Subscribe to:

- `order.completed`
- `subscription.activated`
- `subscription.payment_succeeded`
- `subscription.canceling`
- `subscription.uncanceled`
- `subscription.updated`
- `subscription.canceled`
- `subscription.past_due`
- `refund.succeeded`
- `refund.failed`

The server verifies `X-Waffo-Signature` against the exact raw request bytes, rejects the wrong signed mode, and rejects a signed Store ID that does not match `WAFFO_STORE_ID` before any database write. Do not transform or reserialize the webhook body. Checkout TEST-access flags must never gate webhook fulfillment: a valid TEST event for a deployment configured with `WAFFO_ENVIRONMENT=test` must reach the idempotent processor.

## Manual TEST validation

Waffo's installed SDK documentation identifies this TEST card number:

```text
4576 7500 0000 0110
```

Confirm the current expiry and CVC instructions in Waffo TEST Dashboard before use. Never substitute a real card. No TEST checkout or payment was performed automatically by this repository task.

Validate in this order:

1. Confirm the TEST migration exists and `GET /api/billing/status` returns a Free status for a new browser session.
2. Create Starter checkout with `POST /api/checkout` body `{ "plan": "starter" }`; confirm the response is an HTTPS Waffo TEST URL.
3. Complete only a simulated TEST payment and confirm Waffo delivers a signed `order.completed` event.
4. Confirm one order and one 3,000-row grant appear for the billing subject; the browser receives no raw payload or internal database ID.
5. Redeliver the same event and confirm `payment_events` prevents a second fulfillment.
6. Deliver a different event that represents the same order and confirm the business grant key prevents a second grant.
7. Repeat with Advanced and confirm exactly 8,000 rows are granted once.
8. Validate Pro activation and one renewal period; replay the renewal and confirm the period grant remains exactly 8,000 rows.
9. Validate canceling, uncanceled, canceled, and past-due events without creating extra grants.
10. Validate `refund.succeeded` adds an adjustment without deleting grants or usage; `refund.failed` must not revoke allowance.
11. Trigger an export failure and confirm its reservation is released. Trigger a partial export and confirm only real returned rows are committed.
12. Open `/payment/success` without a webhook and confirm it cannot grant anything; after fulfillment, confirm finite polling reflects database state.

Log only safe event/order identifiers and result codes. Never log credentials, raw payloads, buyer contact data, card data, checkout cookies, or follower data.

## Promotion to Production

Do not reuse TEST values. Create a separate Production environment set, apply the reviewed migration to the Production Supabase project, configure the Production webhook from [waffo-production-integration.md](./waffo-production-integration.md), and redeploy. A real Production payment remains a separately authorized launch test and is not part of ordinary code verification.
