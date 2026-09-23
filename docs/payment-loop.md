# Payment loop architecture

This document defines the trust boundary for IG Follower Exporter's anonymous Waffo billing flow.

```text
Browser plan key
  -> server checkout catalog
  -> Waffo hosted checkout
  -> signed raw-body webhook
  -> durable Supabase event and order
  -> insert-only entitlement grant
  -> atomic export reservation
  -> actual-row settlement or release
```

Waffo proves payment events. Supabase owns entitlement and usage. The success page is display-only.

## Security invariants

- The browser submits an internal plan key only. Product ID, price, currency, billing type, and row count are server decisions.
- Waffo credentials, Supabase service-role credentials, SocialCrawl credentials, raw webhook payloads, and billing subject IDs never enter client-readable state.
- The server generates an unguessable billing subject and stores it in a `Secure` Production, `HttpOnly`, `SameSite=Lax` cookie.
- Checkout metadata contains only a server-generated checkout reference and non-secret catalog context.
- Webhooks use the Node.js runtime, `request.text()`, `X-Waffo-Signature`, and the official SDK before any database write.
- Signed event mode, `STO_...` Store ID, checkout reference, catalog plan, Product ID, currency, and payment state must agree before fulfillment. The checkout `MER_...` Merchant ID and webhook Store ID are distinct server configuration values.
- Success or cancel redirects never mutate payment state.

## Durable records

Migration `supabase/migrations/001_payment_loop.sql` creates:

| Record | Purpose |
| --- | --- |
| `billing_subjects` | Anonymous server-generated billing identity |
| `checkout_references` | Pending server checkout mapped to a billing subject and plan |
| `payment_events` | Durable webhook delivery claim and processing status |
| `orders` | Unique Waffo business order mapped to the checkout |
| `subscriptions` | Current conservative subscription lifecycle state |
| `entitlement_grants` | Insert-only Free, one-time, and billing-period row grants |
| `entitlement_adjustments` | Insert-only refund/revocation audit entries |
| `entitlement_usage` | Atomic row reservations, committed actual use, and releases |

All browser access is denied by Row Level Security. Server Route Handlers use only the service role. See [deployment.md](./deployment.md#3-supabase-durable-billing-database) before applying the migration.

## Idempotency

Provider-delivery idempotency is enforced by the unique `(provider, provider_event_id)` key in `payment_events`. A processing claim token prevents an old worker from marking a newly retried claim complete.

Business fulfillment has separate uniqueness:

- Waffo provider order IDs are unique in `orders`.
- One-time grants use an order-scoped provider grant key.
- Subscription grants use a subscription-and-billing-period grant key.
- Refund adjustments use an order-scoped adjustment key.
- The 500-row Free grant is unique per billing subject and cannot be restored by refreshing the page or clearing `localStorage`.

All grants are inserts. A replay reads or conflicts with the existing business record; it never resets an already-consumed balance.

Because the product deliberately has no account system, the HttpOnly cookie is the browser-to-subject binding. Clearing all site cookies or using a new browser creates a new anonymous subject and therefore a new Free grant; Cloudflare rate limits reduce but do not eliminate that abuse case. Clearing the cookie also removes the browser's direct access to paid allowance even though the durable database records remain. A future account/recovery flow would be required for cross-device access and self-service recovery.

## Entitlement rules

- **Free:** one durable 500-row grant per billing subject.
- **Starter:** 3,000 rows once for a verified completed payment.
- **Advanced (`scale`):** 8,000 rows once for a verified completed payment.
- **Legacy Pro Monthly (`subscription`):** 8,000 rows for each successfully paid, valid billing period.
- **Pro Monthly (`pro_49`):** 25,000 rows for each successfully paid, valid billing period.
- **Every new export job consumes rows:** downloading the same completed CSV again during its 24-hour availability window does not create another job or consume rows again; a later new export does.
- **Past due or canceled:** no new period grant.
- **Canceling:** current valid period remains available until its end.
- **One-time refund succeeded:** append a negative adjustment without deleting grant or usage history. Subscription refunds are recorded, but entitlement changes wait for authoritative subscription lifecycle events.
- **Refund failed:** retain entitlement and record the event outcome.

## Export accounting

The export Route validates its normal request and Turnstile boundary before reserving rows. Supabase serializes reservation against the billing subject, subtracting active reservations and committed usage from valid grants and adjustments.

The Route limits retrieval/output to the reserved allowance, preserves SocialCrawl cursor and time-budget behavior, and settles only the number of follower rows actually returned to the CSV. It releases the reservation if SocialCrawl or CSV processing fails. This prevents concurrent overspend and prevents failed or partial exports from charging rows that were not delivered.

## Status and success page

`GET /api/billing/status` derives a safe summary from the server cookie and database:

- plan
- subscription status
- remaining and total rows
- billing period end
- whether a verified payment has been confirmed
- whether a checkout is still processing

It does not return raw Waffo payloads, credentials, checkout references, provider order IDs, or internal database IDs. `/payment/success` polls this endpoint a finite number of times and displays only the database result. Visiting the URL alone cannot create an order or grant.

## Environment and operations

- TEST instructions: [waffo-test-integration.md](./waffo-test-integration.md)
- Production instructions: [waffo-production-integration.md](./waffo-production-integration.md)
- Complete deployment checklist: [deployment.md](./deployment.md)

Repository tests use mocks and fixtures. This implementation does not automatically configure Supabase, Vercel, or Waffo Dashboard and does not perform a real Production payment.
