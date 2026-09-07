# Waffo TEST integration

This integration is intentionally limited to Waffo TEST mode. It does not add pricing UI, authentication, entitlements, credits, or a durable webhook store.

## Implemented boundary

- `POST /api/checkout` accepts only one of the public plan keys `starter`, `scale`, `subscription`, or `test`.
- Product IDs and currency are selected on the server. Browser-supplied product IDs, currencies, and prices are ignored.
- The `test` plan uses `CNY`; the existing `starter`, `scale`, and `subscription` plans use `USD`.
- Checkout uses the SDK's `checkout.anonymous.create()` flow because this project has no account system.
- `POST /api/webhooks/waffo` reads the raw request body and verifies `X-Waffo-Signature` with the official SDK in the TEST environment.
- The webhook recognizes `order.completed`, `subscription.activated`, and `subscription.canceled` but deliberately grants no access or credits.
- A future fulfillment implementation cannot run unless it supplies a durable, atomic `WaffoEventProcessor`. The delivery ID (`event.id`) is the idempotency key.

## Local TEST setup

1. In the Waffo TEST Dashboard, create the intended one-time and subscription products.
2. Copy their TEST Product IDs into the matching variables in `.env.local`.
3. Add the TEST Merchant ID and TEST RSA private key. For a single-line environment value, encode PEM line breaks as `\n`; the server restores them before initializing the SDK.
4. Never place these values in a `NEXT_PUBLIC_` variable or commit `.env.local`.
5. Restart the local Next.js server after changing environment variables.

Required server-only variables:

```env
WAFFO_ENVIRONMENT=test
WAFFO_MERCHANT_ID=
WAFFO_PRIVATE_KEY=
WAFFO_PRODUCT_ID_19=
WAFFO_PRODUCT_ID_39=
WAFFO_PRODUCT_ID_SUBSCRIPTION_29=
WAFFO_PRODUCT_ID_test=
```

The SDK documents that API-key requests derive TEST versus PROD from the registered credential rather than from an `X-Environment` header. Therefore, the values above must come from the Waffo TEST Dashboard. The client is also configured with `environment: "test"` for SDK operations that use customer sessions, but this does not turn a PROD API credential into a TEST credential.

## Webhook setup

Configure the Waffo TEST webhook destination as:

```text
https://YOUR-HTTPS-TUNNEL.example/api/webhooks/waffo
```

For local testing, expose the local server through a trusted HTTPS tunnel, then register the temporary HTTPS URL in the Waffo TEST Dashboard. Subscribe only to the events needed for the test:

- `order.completed`
- `subscription.activated`
- `subscription.canceled`

The route uses the SDK's built-in TEST verification key resolution. No webhook secret is copied into source code. Keep the raw request body unchanged: parsing and reserializing JSON before verification will invalidate the signature.

## Manual checkout test

Waffo's official site currently shows the TEST card number:

```text
4576 7500 0000 0110
```

Confirm the current expiry/CVC instructions in the Waffo TEST Dashboard before entering them; this repository does not guess values that were not confirmed in the public documentation.

The proposed declined card ending in `0220` was not found in the current public Waffo documentation during this implementation. Confirm it in the Waffo TEST Dashboard or with Waffo support before attempting the declined-payment case. Never substitute a real card.

Expected checks:

1. Create a checkout through `POST /api/checkout` with a whitelisted plan.
2. Confirm the returned URL is HTTPS and opens a Waffo TEST checkout.
3. Complete the TEST purchase only—never use a real card.
4. Confirm Waffo sends a signed TEST webhook and this app returns HTTP 200.
5. Confirm server logs contain only delivery/event/order/store identifiers and do not contain secrets, raw payloads, buyer email, or card data.
6. Confirm the response is `recognized_no_entitlement`; that is expected until a real entitlement model and durable idempotency store are explicitly designed.

## Production blockers

Do not promote this integration to production until all of the following are explicitly designed and reviewed:

- final products, prices, currencies, and public purchase UI;
- customer/account identity and an entitlement or credit model;
- a durable atomic implementation of `WaffoEventProcessor`;
- reconciliation and recovery for webhook processing failures;
- production credential management and a production-only deployment review;
- end-to-end TEST purchases for both one-time and subscription products;
- verified subscription renewal, canceling, cancellation, refund, and failure behavior.

This document is a TEST checklist, not authorization to create Waffo Dashboard resources or make a payment.
