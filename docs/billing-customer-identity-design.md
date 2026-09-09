# Billing Customer Identity Design

Status: design only; no implementation or migration has been applied.

## 1. Current architecture

The current billing identity is an opaque, anonymous UUID stored in the HTTP-only `igexporter_billing_subject` cookie. `lib/billing/identity.ts` validates or creates the UUID, and `ensure_billing_subject` gives each new subject one durable 500-row Free grant.

The payment flow is:

1. `POST /api/checkout` resolves the anonymous subject.
2. A durable `checkout_references` row binds a random checkout reference to that subject.
3. The reference is sent to Waffo as both `orderMerchantExternalId` and signed order metadata (`checkoutRef`).
4. `POST /api/webhooks/waffo` verifies the raw webhook signature and environment.
5. `lib/waffo/fulfillment.ts` validates store, product, amount, currency, metadata, and checkout reference.
6. Orders, subscriptions, grants, adjustments, and usage are stored against `billing_subject_id`.

The current ledger already has two separate idempotency boundaries:

- `payment_events` deduplicates Waffo deliveries by provider event ID.
- Orders and grants use provider order IDs and stable grant keys to prevent a business event from issuing value twice.

`GET /api/billing/status` and export usage operations resolve only the cookie subject. There is no customer table, email identity, cross-device alias, or recovery flow. The Supabase client currently installed is `@supabase/supabase-js`; there is no Supabase Auth SSR integration package in `package.json`.

## 2. Problem

The cookie provides a smooth anonymous experience but is a bearer credential tied to one browser profile. Clearing cookies or changing devices creates a new subject and a new Free grant, while paid grants remain on the old subject.

The system needs a durable identity anchor without turning the product into an account-based application. It must not:

- store plaintext payment email in application billing tables;
- trust an email supplied by a browser as authorization;
- duplicate grants or usage between devices;
- weaken current webhook verification, replay protection, refunds, or subscription lifecycle handling;
- require login, a password, or recovery during the normal first purchase.

A crucial distinction is that a signed Waffo webhook proves that Waffo sent the payload. It does **not** prove that the person using the current browser controls `buyerEmail`. The installed SDK exposes no `buyerEmailVerified` field. A buyer could type another person's email at checkout. Therefore a previously unseen browser must not be attached to an existing customer's canonical subject solely because a payment webhook contains the same email.

## 3. Target UX

### First purchase on a browser

Anonymous visit → automatic billing cookie → checkout → verified webhook → allowance is granted to the current subject → the same browser sees it automatically.

No registration, username, password, or manual Restore Purchase step is required. When the email identity has no existing customer, the webhook may create a customer whose canonical subject is the checkout subject.

### Returning on the original browser

The existing canonical cookie continues to work without any Auth UI. Later purchases and subscription events resolve to the same canonical ledger.

### New browser or lost cookie

The user chooses **Restore purchase**, enters the payment email, follows a Supabase Auth Magic Link, and returns to the site. Only after the server validates the Supabase user and verified email does it bind the new anonymous subject to the existing canonical subject and replace the browser cookie with the canonical subject cookie.

If a new browser buys before restoring, its new purchase must be usable immediately on its own subject. If the Waffo email already maps to another customer, the webhook records a pending match but must not expose or merge the existing customer's balance. Magic Link verification is required to unify them.

The homepage remains anonymous and tool-first. Restore is an optional recovery action, not a traditional login or registration flow.

## 4. Data model

Use additive tables and keep the existing entitlement ledger keyed by `billing_subject_id`.

### `billing_customers`

| Column | Purpose |
| --- | --- |
| `id uuid primary key` | Internal customer ID |
| `email_identity_hmac text not null unique` | Versioned HMAC digest; never plaintext email |
| `hmac_key_version smallint not null` | Allows controlled secret rotation |
| `canonical_subject_id uuid not null unique references billing_subjects(id)` | The single entitlement and usage source of truth |
| `email_verified_at timestamptz null` | Set only after a successful Magic Link ownership challenge |
| `created_at timestamptz` | Audit timestamp |
| `updated_at timestamptz` | Audit timestamp |

Store the digest in a canonical encoding such as lowercase hex. A uniqueness constraint should include the key version if more than one active digest version can coexist.

### `billing_customer_subjects`

| Column | Purpose |
| --- | --- |
| `customer_id uuid references billing_customers(id)` | Owning customer |
| `subject_id uuid references billing_subjects(id) unique` | A previously observed browser subject |
| `link_state text` | `canonical` or `verified_alias` |
| `link_source text` | `waffo_first_purchase`, `magic_link`, or controlled reconciliation |
| `verified_at timestamptz null` | Present only after an ownership-verifying flow |
| `created_at timestamptz` | Audit timestamp |

The customer plus subject pair is unique, and only one `canonical` member is permitted per customer. Unverified matches are deliberately excluded from this authorization table.

Use a separate `billing_identity_claims` table for an unverified match between an unknown checkout subject and an existing email HMAC. It may contain subject ID, customer ID or HMAC reference, provider order ID, state, and timestamps, but no plaintext email. Keeping candidates out of the authorization mapping prevents an accidental query from treating a pending match as an alias.

### Why not only add `customer_id` to `billing_subjects`?

A direct nullable `customer_id` column is possible, but it does not by itself distinguish an unverified Waffo email match from a verified alias and makes safe recovery/auditing harder. The separate mapping table records provenance and verification state without rewriting existing subject rows. `billing_customers.canonical_subject_id` remains the authoritative destination.

### Canonicalization functions

Add transaction-safe database functions rather than composing the operation across several client calls:

- `resolve_canonical_billing_subject(subject_id)` returns the canonical subject only for a canonical or verified alias; otherwise returns the input subject.
- `bind_verified_email_identity(subject_id, email_hmac, key_version)` locks matching rows, creates or finds the customer, adds a verified alias, and returns the canonical subject.
- `bind_waffo_purchase_identity(subject_id, email_hmac, key_version)` may create a new customer when no digest exists, or confirm an already-linked subject. If the digest belongs to a different customer, it records only a pending match and returns the checkout subject.

All new paid grants, subscription state, refunds, status reads, reservations, settlements, and releases must operate on the resolved canonical subject. No grant or usage row is copied to a device subject.

## 5. Identity security model

### Email normalization and HMAC

Define one server-only normalization contract and version it before rollout. Recommended version 1:

1. Reject empty, oversized, or syntactically invalid values.
2. Trim surrounding whitespace.
3. Apply Unicode normalization consistently.
4. Lowercase the normalized address consistently.

Then compute:

```text
email_identity_hmac = HMAC-SHA256(
  BILLING_IDENTITY_HMAC_SECRET,
  normalizedEmail
)
```

A bare SHA-256 email digest is prohibited because the email address space is enumerable. The HMAC secret is server-only, environment-specific, at least 32 random bytes, and never logged or returned. Normalization and key versions must be persisted because silently changing either would make existing customers undiscoverable.

Application billing tables store only the digest. Supabase Auth necessarily stores the email in its managed Auth schema; that is separate from the application's billing schema and must be covered by the privacy policy and retention configuration.

### Authorization rules

- A signed Waffo `buyerEmail` is suitable for creating a new customer identity candidate and correlating payment events.
- It is not sufficient to attach an unknown browser to an existing customer.
- Browser-supplied email is never an entitlement credential.
- Cross-device recovery requires a server-validated Supabase Auth user with a verified email.
- The server must obtain the user from Supabase Auth, not accept a client-provided `userId`, email, session contents, or localStorage flag.
- Paid identity remains in an HTTP-only, Secure, SameSite cookie. It is never stored in localStorage.

## 6. Waffo webhook binding flow

The installed `@waffo/pancake-ts` version is `0.19.1`. Its exact common webhook field is:

```ts
event.data.buyerEmail: string
```

The SDK's `WebhookEventData` declaration and bundled webhook guide say the Order section is present on all events and list `buyerEmail` as required. Therefore it is documented on:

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

Other safe signed correlation fields are:

- `data.orderId`, always present, for the Waffo order/subscription business record;
- `data.orderMerchantExternalId`, optional in the type but documented on order, payment, subscription, and inherited refund events;
- `data.orderMetadata`, optional in the type, containing the existing checkout reference when Waffo returns the metadata created by this application;
- top-level `id` for delivery idempotency, `eventId` for the business event, `storeId`, and `mode`.

`data.merchantProvidedBuyerIdentity` is optional and comes from a merchant-provided checkout identity. The current anonymous checkout does not set it, so it must not be used for binding. `eventId`, `orderId`, metadata, and external IDs correlate trusted payment records; none proves email ownership.

After the existing signature, environment, store, product, checkout-reference, amount, currency, and event-state checks pass:

1. Validate and normalize `data.buyerEmail` at runtime even though the TypeScript field is required.
2. Compute its HMAC without logging either email or digest.
3. Ask the atomic Waffo binding function for the safe fulfillment subject.
4. If no customer exists, create one with the checkout subject as canonical.
5. If the checkout subject is already a canonical or verified member of that customer, use its canonical subject.
6. If the digest already belongs to another customer and the checkout subject is unknown, do not link it. Record a pending match and fulfill the new purchase to the checkout subject so the purchaser receives what they just bought without gaining access to the existing customer's ledger.
7. Continue existing event and grant idempotency unchanged.

If the runtime payload unexpectedly lacks a valid email, payment fulfillment must not be withheld. Fulfill against the trusted checkout subject, record a non-sensitive identity-binding failure code for reconciliation, and never guess a field or persist raw payload email data.

Refund and subscription lifecycle events first resolve the subject through the provider order/checkout already stored by the system. Email must not redirect an existing order to a different subject after the fact.

## 7. Magic Link recovery flow

1. The user explicitly opens Restore Purchase and submits an email to a rate-limited endpoint.
2. The endpoint requests a Supabase Auth Magic Link and always returns the same generic response to prevent customer enumeration.
3. The link returns to an allow-listed HTTPS callback. The implementation uses the official Supabase SSR/PKCE pattern and Secure, HTTP-only cookies where supported.
4. The callback server exchanges/verifies the code and calls the authoritative Supabase user lookup. It rejects missing users, missing emails, and unverified emails.
5. The server normalizes the verified email, computes the HMAC, and calls the atomic verified-binding function with the current anonymous subject.
6. If a customer exists, the function returns its canonical subject and creates a verified alias. If none exists, the response remains generic and no paid identity is created from browser claims alone.
7. The response rotates `igexporter_billing_subject` to the canonical subject ID. The prior browser subject is retained only as an audited alias; its Free or paid grants are not copied.
8. `/api/billing/status` resolves the canonical subject and immediately shows the existing plan and remaining rows.
9. Because Auth is only an ownership challenge, the temporary Auth session may be cleared after successful binding. The anonymous billing cookie remains the day-to-day identity.

The callback must bind a signed recovery intent containing a nonce, expiry, expected origin, and initiating subject so an unrelated link cannot silently overwrite a browser's billing identity. Define and test behavior when a link is opened on a different device or browser where the PKCE verifier or recovery-intent cookie is absent; safest default is to require restarting recovery on that device.

## 8. Multi-device behavior

For Mac Chrome subject A, iPhone subject B, and new computer subject C:

- A's first purchase creates customer X with canonical subject A.
- A continues using A with no Auth step.
- B and C remain independent anonymous subjects until each proves control of X's email through Magic Link.
- After verification, B and C become verified aliases of X and receive a new cookie containing A.
- All devices then read, reserve, consume, settle, and release rows against A.
- The balance is one shared ledger. An 8,000-row grant remains 8,000 total, not 8,000 per device.
- Concurrency remains protected by the existing subject row locks, now always taken on canonical A.
- Free grants previously created for B and C remain historical rows on those noncanonical subjects but are not transferred, counted, or reissued after binding.

## 9. Database migration plan

Create a new additive migration, leaving `001_payment_loop.sql` unchanged.

1. Add `billing_customers` and `billing_customer_subjects` with foreign keys, state checks, timestamp checks, and unique indexes.
2. Add optional non-sensitive binding-status/error fields or a separate audit table; do not store email or webhook raw payload.
3. Add the three canonicalization/binding RPCs described above as `security definer`, with a fixed `search_path`, revoked public access, and service-role-only grants.
4. Update billing status and entitlement mutation RPCs to canonicalize the subject under a database lock.
5. Make canonical selection, alias creation, and collision handling transactional. Concurrent first webhooks for the same HMAC must converge through the unique constraint without issuing value twice.
6. Do not rewrite or duplicate existing grants and usage during schema deployment.
7. Add explicit protections against alias chains and cycles: every alias resolves directly to the customer's single canonical subject.

Before enabling canonical writes, test rollback semantics. Once new grants can be written to a canonical subject for an aliased browser, rolling back application code to cookie-only reads would hide valid value from that browser.

## 10. API changes

Expected additions and narrow changes in a later implementation phase:

- `POST /api/billing/recovery/start`: rate-limited, generic response, starts a Magic Link challenge; never returns whether a customer exists.
- An Auth callback such as `GET /auth/callback`: verifies the Supabase user server-side, binds the current subject, rotates the billing cookie, and redirects to a fixed same-origin destination.
- `GET /api/billing/status`: resolve verified aliases to the canonical subject and rotate stale alias cookies; response need not expose email.
- Billing identity/store APIs: add HMAC identity, canonical resolution, and atomic binding methods.
- Waffo fulfillment: read the exact verified `data.buyerEmail`, create or confirm safe bindings, and always fulfill/refund against the order's resolved subject.
- Export entitlement paths: resolve the canonical subject before reserve/settle/release. SocialCrawl, CSV, and Turnstile behavior remains unchanged.
- A small optional Restore Purchase UI; no login gate and no change to anonymous checkout.

## 11. Security / abuse cases

- **Email impersonation at checkout:** a signed `buyerEmail` is not ownership proof. A new subject matching an existing HMAC remains pending until Magic Link verification.
- **Client email claim:** never accept an email/HMAC/customer ID from the client as authorization.
- **Enumeration:** return generic recovery responses and generic callback failures; rate limit by IP and normalized challenge target through privacy-preserving controls.
- **Magic Link replay:** rely on one-time Supabase codes, short-lived signed recovery intents, strict redirect allow-lists, and state/nonce validation.
- **Session spoofing:** obtain the verified user from Supabase on the server; do not trust decoded client claims alone.
- **Cookie theft/fixation:** rotate to the canonical UUID only after verification; keep HTTP-only, Secure, SameSite protections; never accept arbitrary non-UUID subjects.
- **Free-grant farming:** recovery does not call `ensure_billing_subject` for a new replacement identity or copy a Free grant. Existing anonymous grants on aliases are excluded from the canonical ledger.
- **Grant replay:** keep both provider-event and grant/order uniqueness keys unchanged.
- **Race conditions:** serialize customer creation, alias binding, canonical resolution, and entitlement mutations in database transactions with row locks.
- **Account collision:** never silently merge two existing paid canonical ledgers based only on matching Waffo email. Quarantine for verified/manual reconciliation.
- **Email changes/recycling/shared inboxes:** HMAC identity is only as strong as current mailbox control. Provide operational recovery/revocation procedures; do not infer equivalence between different addresses.
- **HMAC leakage:** never log email digests alongside public/request identifiers; a leaked secret would make digests enumerable.
- **Secret rotation:** version HMACs and use a staged dual-read/re-HMAC procedure. Replacing the secret without migration breaks recovery.
- **Open redirects:** callback destinations are fixed or allow-listed same-origin paths.
- **RLS/RPC exposure:** new tables remain service-role managed, RLS enabled, and public execute privileges revoked.

## 12. Backward compatibility

- Existing anonymous users and cookies keep working.
- Existing checkout contracts, metadata, product IDs, pricing, webhook signature verification, and dual idempotency remain unchanged.
- Existing paid grants, usage, subscription state, and refund adjustments remain authoritative.
- Users are not forced into Supabase Auth.
- A missing identity feature or Auth outage must not block a verified payment grant to its trusted checkout subject.
- Recovery must never issue a grant or change subscription/refund history.
- SocialCrawl, CSV, Turnstile, Analytics, SEO, canonical URLs, sitemap, and robots are outside this change.

## 13. Existing anonymous customer migration strategy

Existing billing rows contain no email identity, so they cannot be safely backfilled by guessing. The migration is progressive:

1. Preserve every existing subject and its ledger unchanged.
2. Bind customers from new verified Waffo events going forward.
3. Original browsers retain immediate access through their current cookie.
4. A legacy purchase becomes cross-device recoverable only after the system receives a verified Waffo event containing `buyerEmail` that can be safely correlated to its existing order/checkout, or through a separately designed Waffo-supported reconciliation process.
5. Do not claim a legacy customer from an email typed into Restore Purchase when no HMAC mapping exists.
6. Do not invent a Waffo history API. If Waffo provides an official signed redelivery or order-query capability, audit its exact contract before adding a controlled backfill job.
7. If one verified email is later found against multiple already-paid subjects, do not simply choose one and discard or duplicate the others. Quarantine the collision and run an audited ledger-consolidation procedure that preserves order/grant/usage history and excludes duplicate Free grants.

This means rollout cannot promise immediate cross-device recovery for every pre-feature buyer. It can promise no loss of existing access and safe recovery as identities are verified/backfilled.

## 14. Test plan

### Identity primitives

- normalization is deterministic for whitespace, case, and Unicode policy;
- HMAC is stable for the same version/key and differs across secrets;
- plaintext email never appears in billing writes, logs, API responses, or snapshots;
- empty/invalid email and missing secret fail safely;
- key-version rotation works without identity loss.

### Waffo binding

- use the exact `data.buyerEmail` fixture on every supported event family;
- first email identity creates a customer with the checkout subject canonical;
- the same known subject resolves to the same canonical subject;
- an unknown subject matching an existing email becomes pending and cannot read the existing balance;
- missing/invalid email still fulfills to the trusted checkout subject without identity binding;
- merchant-provided identity is not assumed because checkout does not set it;
- existing event replay and grant/order idempotency tests remain unchanged;
- refund and subscription events cannot move an order between subjects based on email.

### Magic Link recovery

- unverified, expired, replayed, wrong-origin, and malformed callbacks fail closed;
- verified Supabase email binds only to its HMAC customer;
- nonexistent HMAC returns a generic result and creates no entitlement;
- recovery rotates the cookie and does not create Free or paid grants;
- alias B and C status matches canonical A;
- opening a link without the initiating recovery state does not bind;
- repeated recovery is idempotent.

### Ledger and concurrency

- A/B/C share one balance and concurrent reservations cannot overspend it;
- no rows are copied during binding;
- alias Free grants are not counted after canonicalization;
- simultaneous first webhook/customer creation converges safely;
- simultaneous binding and fulfillment cannot split grants;
- existing migration, billing identity, payment status, fulfillment, checkout, webhook, subscription, refund, and usage tests continue to pass.

### Abuse and privacy

- checkout with a victim's known email cannot expose the victim's ledger;
- recovery endpoint does not reveal customer existence;
- rate limits and email-send throttles are enforced;
- no email, Magic Link token, session token, HMAC secret, or billing cookie leaks to analytics or client storage.

## 15. Rollout plan

1. Finalize normalization policy, threat model, privacy text, Auth email template, redirect allow-list, and secret-rotation runbook.
2. Configure Supabase Auth and production SMTP/redirect settings manually; create environment-specific HMAC secrets.
3. Apply the additive schema/RPC migration with identity behavior disabled.
4. Deploy canonical resolution in compatibility mode where every unmapped subject resolves to itself.
5. Enable Waffo identity capture for new events, initially monitoring only safe status codes and counts without email/digest logging.
6. Enable canonical writes for newly created customers after concurrency and rollback tests pass.
7. Enable Magic Link recovery to a small cohort, then all users.
8. Monitor webhook failures, pending collisions, recovery send/success rates, alias resolution failures, duplicate-grant attempts, and entitlement invariants.
9. Plan a separate, explicitly audited legacy reconciliation phase if Waffo offers a suitable official capability.

Required or likely environment variables for the later implementation:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
BILLING_IDENTITY_HMAC_SECRET=
BILLING_IDENTITY_HMAC_KEY_VERSION=1
```

The existing server-only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` remain. The public Supabase publishable key is not a secret; the service-role key and HMAC secret must never use a `NEXT_PUBLIC_` prefix. If recovery initiation is implemented entirely server-side, direct browser use of the public variables can be minimized, but the official Supabase SSR integration still commonly uses URL plus publishable key. No Vercel settings are changed in this phase.

## 16. Rollback plan

- Feature-flag and disable the Restore UI and new recovery initiation first.
- Stop creating new pending matches/customer bindings while continuing ordinary payment fulfillment.
- Keep the additive tables and audit mappings; do not drop or rewrite ledger data during an incident.
- Preserve canonical resolution for any subject that already has canonical grants. Once a grant has been written to a canonical subject for an alias, reverting to cookie-only lookup would hide valid allowance.
- If canonical writes have not yet been enabled, application behavior can fall back to the original subject unchanged.
- Roll back Auth/session code independently from webhook fulfillment.
- Resolve integrity problems with forward migrations and audited repair scripts, never by deleting orders, grants, adjustments, or usage.

## 17. Exact files expected to change

This design phase changes only this document. A later implementation is expected to add or modify:

### Database and server identity

- `supabase/migrations/002_billing_customer_identity.sql` (new)
- `lib/billing/customer-identity.ts` (new; normalization and HMAC, server-only)
- `lib/billing/identity.ts`
- `lib/billing/store.ts`
- `lib/billing/types.ts`

### Auth recovery

- `lib/supabase/auth.ts` or equivalent server/client SSR helpers (new)
- `app/api/billing/recovery/start/route.ts` (new)
- `app/auth/callback/route.ts` (new)
- `components/billing-recovery.tsx` (new)
- `components/payment-status.tsx`
- `components/pricing-section.tsx` only if that surface is selected to host the optional recovery entry point

### Payment and entitlement integration

- `lib/waffo/fulfillment.ts`
- `app/api/billing/status/route.ts`
- `app/api/instagram/export/route.ts`

The existing checkout request contract, Waffo signature module, SocialCrawl modules, CSV code, Turnstile code, SEO content, and existing migration file should not change unless implementation testing proves a narrowly scoped necessity.

### Tests and configuration

- new `tests/billing-customer-identity.test.ts`
- new recovery route tests
- extensions to `tests/payment-fulfillment.test.ts`, `tests/payment-status.test.ts`, `tests/billing-migration.test.ts`, `tests/export-entitlement.test.ts`, and `tests/export-route.test.ts`
- `package.json` / lockfile only if the implementation adopts the official Supabase SSR package
- `.env.example` and `docs/deployment.md` for documented variables and manual Supabase configuration

No business code, migration, package, payment logic, SEO file, or environment configuration is changed by this design document.
