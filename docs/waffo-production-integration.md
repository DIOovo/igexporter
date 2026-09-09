# Waffo Production integration

The Production payment surface includes pricing, anonymous Waffo checkout, verified webhooks, and trusted plan recognition. It does not yet include customer accounts, durable entitlement storage, or paid export enforcement.

## Production plans

| Checkout plan | Product environment variable | Billing | Intended allowance |
| --- | --- | --- | --- |
| `starter` | `WAFFO_PRODUCT_ID_19` | One time | 3,000 follower rows |
| `scale` | `WAFFO_PRODUCT_ID_39` | One time | 8,000 follower rows |
| `subscription` | `WAFFO_PRODUCT_ID_SUBSCRIPTION_29` | Monthly | 8,000 follower rows per month plus unlimited repeat exports |

The browser sends only the checkout plan. Product ID, currency, billing metadata, rows, and the success URL are selected on the server. Production rejects the local `test` plan.

## Required Production environment

```env
WAFFO_ENVIRONMENT=prod
WAFFO_MERCHANT_ID=
WAFFO_PRIVATE_KEY=
WAFFO_PRODUCT_ID_19=
WAFFO_PRODUCT_ID_39=
WAFFO_PRODUCT_ID_SUBSCRIPTION_29=
SITE_URL=https://igfollowerexporter.com
```

All Waffo values except `WAFFO_ENVIRONMENT` are configured in the Waffo Production Console or copied from its Production products. Never copy the private key into Git, a client component, browser storage, analytics, logs, or a `NEXT_PUBLIC_` variable.

The Waffo SDK derives the API request environment from the registered credential. `WAFFO_ENVIRONMENT=prod` is an application fail-closed marker and selects the Production webhook verification key; it cannot convert a TEST credential into a Production credential.

## Checkout and return pages

- Checkout creation: `POST /api/checkout`
- Success return: `/payment/success`
- Cancel page: `/payment/cancel`

The installed SDK supports `successUrl`, which is set from `SITE_URL`. Its checkout type does not expose a `cancelUrl`, so configure the cancel return in the Waffo Production Console if that control is available there.

## Webhook

Configure this Production endpoint in Waffo:

```text
https://igfollowerexporter.com/api/webhooks/waffo
```

Subscribe to the SDK-confirmed events needed for one-time and subscription lifecycle processing:

- `order.completed`
- `subscription.activated`
- `subscription.payment_succeeded`
- `subscription.canceling`
- `subscription.uncanceled`
- `subscription.updated`
- `subscription.canceled`
- `subscription.past_due`

The route reads the raw body, verifies `X-Waffo-Signature` with the official SDK, and rejects any event whose `mode` does not match `WAFFO_ENVIRONMENT`.

The installed SDK's `WebhookEventData` type does not expose a top-level Product ID. Checkout therefore records the server-selected Product ID and plan in Waffo order metadata. After signature verification, the webhook requires both metadata fields to match the current server-side Product ID mapping before recognizing a purchase.

## Entitlement blocker

Recognized webhook events currently return `recognized_no_entitlement`. They do not grant rows or activate a subscription because the application has no user account, purchase table, subscription table, or durable idempotency store.

Before accepting paid customers, implement and review:

1. A trusted buyer identity and account-binding flow.
2. Durable purchase and subscription storage.
3. An atomic `WaffoEventProcessor` keyed by webhook delivery ID.
4. Server-side enforcement for one-time rows, monthly rows, and repeat-export rules.
5. Reconciliation for failed or delayed webhooks.
6. A precise definition of a repeat export that does not imply unlimited new SocialCrawl requests.

Do not use local storage, session storage, or unsigned cookies as paid entitlement state.
