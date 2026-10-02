# Production deployment guide

This guide prepares IG Exporter for the intended request path:

```text
Visitor
  -> Cloudflare DNS, WAF, rate limiting, cache rules, and Turnstile
  -> Vercel
  -> Next.js Route Handlers
  -> Supabase (billing truth) and SocialCrawl (follower data)
```

No dashboard, DNS, indexing, or production deployment action is completed by repository code. Complete every manual checklist below before launch.

## 1. Production prerequisites

- A GitHub repository containing this project.
- A Vercel account and project.
- A production domain managed in Cloudflare.
- A Cloudflare Turnstile widget for the production hostname.
- A SocialCrawl key with a known credit budget.
- A Supabase project for durable payment events, orders, entitlements, subscriptions, and usage.
- A chosen finite `INSTAGRAM_EXPORT_MAX_PAGES` value based on budget and Vercel duration limits.
- A Vercel plan decision. Vercel Web Analytics custom events currently require Pro or Enterprise.

Do not copy `.env.local` into Git. Configure secrets in Vercel Project Settings and keep separate Turnstile widgets for local, preview, and production environments.

## 2. Required environment variables

Configure these variables in Vercel for Production. Configure Preview values separately when preview deployments need working exports.

| Variable | Exposure | Purpose |
| --- | --- | --- |
| `SOCIALCRAWL_API_KEY` | Server only | Authenticates SocialCrawl requests |
| `INSTAGRAM_EXPORT_MAX_PAGES` | Server only | Finite followers page cap per export |
| `SITE_URL` | Server/build | Exact HTTPS production origin used by canonical, Open Graph, schema, sitemap, and robots |
| `NEXT_PUBLIC_TURNSTILE_ENVIRONMENT` | Public/build | Explicit `test` or `prod` Turnstile credential selection |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY_TEST` | Public/build | TEST widget Site Key used when the selector is `test` |
| `TURNSTILE_SECRET_KEY_TEST` | Server only | TEST Siteverify Secret Key |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY_PROD` | Public/build | Production widget Site Key used when the selector is `prod` |
| `TURNSTILE_SECRET_KEY_PROD` | Server only | Production Siteverify Secret Key |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Public/build | Legacy single-widget compatibility only |
| `TURNSTILE_SECRET_KEY` | Server only | Legacy single-widget compatibility only |
| `SUPABASE_URL` | Server only | Supabase project that contains the billing migration |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Administrative server credential used by billing Route Handlers and webhook fulfillment |
| `SUPABASE_PUBLISHABLE_KEY` | Server only in this application | Supabase Auth public credential used by server Route Handlers for one-shot Magic Link recovery |
| `BILLING_IDENTITY_HMAC_SECRET` | Server only | HMAC-SHA256 secret used to correlate verified billing emails without storing plaintext email |
| `WAFFO_ENVIRONMENT` | Server only | Explicit `prod` marker for Production checkout and webhook verification |
| `WAFFO_MERCHANT_ID` | Server only | Waffo Production checkout Merchant ID (`MER_...`) |
| `WAFFO_STORE_ID` | Server only | Expected Waffo Production webhook Store ID (`STO_...`) |
| `WAFFO_PRIVATE_KEY` | Server only | RSA private key used by the Waffo SDK to sign requests |
| `WAFFO_PRODUCT_ID_19` | Server only | Starter Export Pack Production Product ID |
| `WAFFO_PRODUCT_ID_39` | Server only | Advanced Export Pack Production Product ID |
| `WAFFO_PRODUCT_ID_SUBSCRIPTION_29` | Server only | Legacy Pro Monthly ($29 / 8,000 rows) Production Product ID |
| `WAFFO_PRODUCT_ID_PRO_49` | Server only | Public Pro Monthly ($49 / 25,000 rows) Production Product ID |
| `WAFFO_PRODUCT_ID_TRACKING_WEEKLY` | Server only | Tracking Weekly ($4.99/week, 4,000 monitored followers) Product ID; checkout remains disabled while empty |
| `WAFFO_PRODUCT_ID_TRACKING_PRO` | Server only | Tracking Pro ($29/month, 5,000 monitored followers) Product ID; checkout remains disabled while empty |
| `WAFFO_PRODUCT_ID_TRACKING_PLUS` | Server only | Tracking Plus ($49/month, 10,000 monitored followers) Product ID; checkout remains disabled while empty |
| `WAFFO_PRODUCT_ID_TRACKING_YEARLY` | Server only | Tracking Yearly ($290/year, 5,000 monitored followers) Product ID; checkout remains disabled while empty |

Vercel Web Analytics does not require an additional environment variable for the standard Vercel integration. The selected `NEXT_PUBLIC_TURNSTILE_*` values are embedded at build time, so redeploy after changing the selector or Site Key.

Production `SITE_URL` must look like `https://example.com`, with the final canonical hostname. Production builds fail when it is missing or still uses a placeholder hostname.

Waffo Production also requires `WAFFO_ENVIRONMENT=prod`. The application uses this marker to reject the local test plan and select the Production webhook verification key. It does not override the environment bound to the Waffo credential, so verify that the Merchant ID, Store ID, and private key were created in the Waffo Production Console. `WAFFO_MERCHANT_ID` must be `MER_...`; `WAFFO_STORE_ID` must be `STO_...`. They are separate identifiers and cannot be swapped.

`SUPABASE_SERVICE_ROLE_KEY` and `BILLING_IDENTITY_HMAC_SECRET` must never use a `NEXT_PUBLIC_` prefix, enter browser code, or appear in logs. `SUPABASE_PUBLISHABLE_KEY` is not a secret, but this implementation needs it only in server Route Handlers, so it is intentionally not exposed through `NEXT_PUBLIC_*`. This integration does not require `DATABASE_URL`.

Keep environment sets isolated:

- **Preview / TEST:** `WAFFO_ENVIRONMENT=test`, TEST Merchant ID, TEST Store ID, TEST private key, TEST Product IDs, `NEXT_PUBLIC_TURNSTILE_ENVIRONMENT=test`, the TEST Turnstile key pair, a TEST/preview `SITE_URL`, and preferably a non-production Supabase project with migration `001_payment_loop.sql` applied.
- **Production:** `WAFFO_ENVIRONMENT=prod`, Production Merchant ID, Production Store ID, Production private key, Production Product IDs, `NEXT_PUBLIC_TURNSTILE_ENVIRONMENT=prod`, the Production Turnstile key pair, `SITE_URL=https://igfollowerexporter.com`, and the production Supabase project with the same migration applied.

Never mix TEST and Production Waffo credentials or Product IDs. Any environment-variable change requires a new Vercel deployment; `NEXT_PUBLIC_*` values are compiled into the browser bundle at build time.

## 3. Supabase durable billing database

The required additive migrations, applied in order, are:

```text
supabase/migrations/001_payment_loop.sql
supabase/migrations/002_billing_customer_identity.sql
supabase/migrations/003_billing_recovery.sql
```

Apply it to a disposable TEST/preview Supabase project first. After validation, apply the identical reviewed migration to Production using either the Supabase Dashboard SQL Editor or the normal Supabase CLI migration workflow for the correctly linked project.

Safety rules:

1. Confirm the selected Supabase project and environment before applying SQL.
2. Back up production data according to the project's retention policy.
3. Apply the migration as an additive migration. Do not run `supabase db reset`, drop billing tables, or reset a shared/production project.
4. Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PUBLISHABLE_KEY`, and `BILLING_IDENTITY_HMAC_SECRET` in the matching Vercel environment only after all migrations succeed.
5. Keep the service-role key server-only. The browser must never query or mutate these billing tables directly.
6. In Supabase Auth URL Configuration, allow the exact production callback `https://DOMAIN/api/billing/recovery/callback`; do not add wildcard production redirects.

The migration creates these durable records:

- `billing_subjects` and `checkout_references`
- `payment_events` and `orders`
- `subscriptions`
- append-only `entitlement_grants` and `entitlement_adjustments`
- `entitlement_usage` reservations and settlements

It also creates the atomic RPC functions used to create the one-time Free grant, claim webhook events, reserve export rows, settle actual usage, and release failed reservations. Row Level Security is enabled; execution is granted to the Supabase `service_role` only.

After applying it, use read-only checks in the Supabase SQL Editor to confirm the expected objects exist:

```sql
select to_regclass('public.payment_events'),
       to_regclass('public.orders'),
       to_regclass('public.entitlement_grants'),
       to_regclass('public.entitlement_usage');

select proname
from pg_proc
where proname in (
  'ensure_billing_subject',
  'begin_payment_event',
  'reserve_export_rows',
  'settle_export_rows',
  'release_export_rows',
  'grant_entitlement_rows',
  'record_refund_adjustment'
)
order by proname;
```

Do not paste service-role keys or Waffo credentials into the SQL Editor.

## 4. Vercel setup

1. Push the repository to a private or public GitHub repository. Confirm `.env.local` is absent from the repository and commit history.
2. In Vercel, select **Add New Project**, import the GitHub repository, and choose the intended team.
3. Confirm Vercel detects **Next.js**. Do not change the framework or output directory.
4. Keep the install command as `npm install` and the build command as `npm run build` unless the project settings already use equivalent defaults.
5. Apply and validate `supabase/migrations/001_payment_loop.sql` in the Supabase project for this environment.
6. Add every environment variable from section 2 before the first production build. Never paste a server secret into a `NEXT_PUBLIC_` variable.
7. In the Vercel project, enable Web Analytics. Confirm the selected plan supports custom events if `profile_check` and export events are required in the dashboard.
8. Create a production deployment and inspect build logs for configuration errors. Do not expose environment values in logs.
9. Add the final domain under **Project Settings -> Domains**. If Cloudflare remains the authoritative DNS provider, add the exact DNS records requested by Vercel in Cloudflare rather than using Vercel DNS commands.
10. Confirm Vercel provisions a valid TLS certificate and the production deployment responds only over HTTPS.
11. Decide how the public `*.vercel.app` deployment URL is protected. Cloudflare WAF rules apply only to traffic passing through the Cloudflare hostname. Use an available Vercel Firewall or Deployment Protection control, or another verified origin-access policy, so attackers cannot bypass Cloudflare rate limits through the Vercel URL.

After deployment, check:

```text
https://DOMAIN/
https://DOMAIN/robots.txt
https://DOMAIN/sitemap.xml
```

Inspect the rendered HTML and confirm canonical, `og:url`, WebApplication URL, FAQPage data, sitemap URLs, and robots sitemap all use the same production origin.

## 5. Cloudflare DNS and proxy

1. Add the production domain to Cloudflare and complete zone activation.
2. Add the domain to the Vercel project before creating DNS records.
3. Use the DNS targets shown by Vercel for the apex and selected `www` hostname. Do not guess targets because Vercel can provide project-specific records.
4. Enable the Cloudflare proxy for the public production hostname after Vercel verifies the domain.
5. Use Full (strict) SSL/TLS after both Cloudflare and Vercel certificates are valid.
6. Select one canonical hostname. Redirect the alternate hostname to it and set `SITE_URL` to the canonical HTTPS origin.
7. Verify the Vercel origin cannot be used as an unprotected alternative to the Cloudflare hostname.

## 6. Cloudflare Turnstile

1. In Cloudflare, create a Turnstile widget named for the production export flow.
2. Restrict allowed hostnames to the production hostname. Use a separate widget for localhost or preview testing.
3. Choose the managed widget mode unless product testing demonstrates a reason to use another mode.
4. Copy the Site Key to `NEXT_PUBLIC_TURNSTILE_SITE_KEY_PROD` in Vercel Production.
5. Copy the Secret Key to `TURNSTILE_SECRET_KEY_PROD` in Vercel Production. It must never appear in client code or a public environment variable.
6. Set `NEXT_PUBLIC_TURNSTILE_ENVIRONMENT=prod`. Keep Preview/TEST on `test` with the separate `_TEST` key pair.
7. Redeploy because the selector and public Site Key are embedded during the build.
8. Complete a Profile check and confirm the widget appears only after a public profile is ready.
9. Confirm Start Export remains disabled until verification succeeds.
10. Submit an invalid or expired token against the application Route and confirm the response fails without a SocialCrawl Followers request.
11. Monitor Turnstile validation results after launch and rotate keys if exposure is suspected.

The application validates the token action as `instagram_export`. Tokens are single-use and expire after five minutes. The client clears tokens after use, errors, expiration, timeout, and handle changes.

The server currently omits optional `remoteip` from Siteverify because the complete Cloudflare to Vercel trust chain has not been verified in production. If it is later added, first confirm that only Cloudflare can reach the relevant origin and that `CF-Connecting-IP` cannot be spoofed through an alternate origin URL.

## 7. Cloudflare WAF and rate limiting

Create production rules in the Cloudflare dashboard. These are suggested starting values, not permanent product limits.

### Profile starting rule

```text
Expression:
http.request.method eq "POST" and http.request.uri.path eq "/api/instagram/profile"

Counting characteristic: IP source address
Limit: 20 requests per 10 minutes
Action: Block for 10 minutes
```

### Export starting rule

```text
Expression:
http.request.method eq "POST" and http.request.uri.path eq "/api/instagram/export"

Counting characteristic: IP source address
Limit: 3 requests per 10 minutes
Action: Block for 10 minutes
```

### Billing recovery starting rule

```text
Expression:
http.request.method eq "POST" and http.request.uri.path eq "/api/billing/recovery/start"

Counting characteristic: IP source address
Limit: 5 requests per 10 minutes
Action: Block for 10 minutes
```

Supabase Auth also enforces passwordless email send limits, including a per-address cooldown. Keep the Cloudflare IP rule because requests otherwise reach Supabase from shared server infrastructure rather than directly from the visitor. Tune both protections after observing legitimate recovery traffic and delivery failures.

Prefer a normal block response for these JSON/CSV endpoints. An interactive WAF challenge can return HTML to `fetch()` and create confusing application errors. Turnstile already provides the intentional challenge in the export UI.

After launch, review legitimate user failures, source distribution, bot traffic, SocialCrawl credit spend, and export duration. Adjust both thresholds and mitigation time based on real traffic and false-positive rates.

Add WAF rules for known attack patterns only after observing traffic. Do not block verified search engine crawling of public SEO pages. The API rules should match the exact POST paths and should not apply to `/`, `/robots.txt`, or `/sitemap.xml`.

## 8. Cloudflare cache rules

Create a Cache Rule with the following behavior:

```text
When URI Path starts with /api/
Then Cache eligibility = Bypass cache
```

Place this rule before any broad Cache Everything rule. Never override origin `no-store` headers for API responses. Both application Routes already return `Cache-Control`, `CDN-Cache-Control`, and `Vercel-CDN-Cache-Control` values that prohibit storage, but the explicit Cloudflare bypass rule is required as defense in depth.

Verify both endpoints return a dynamic or bypass cache status. Repeat the export with separate browser sessions and confirm no previous CSV can be returned from an edge cache.

## 9. Real visitor IP verification

Cloudflare normally sends `CF-Connecting-IP` to the origin, while Vercel may add its own forwarding headers. Before trusting an IP header inside application code:

1. Send a request through the production Cloudflare hostname.
2. Use restricted Vercel logs or temporary presence-only diagnostics to confirm which headers arrive. Do not log full IP values unless the privacy policy and retention settings allow it.
3. Send the same request to any public Vercel deployment hostname and determine whether client-supplied Cloudflare headers can be spoofed there.
4. Protect or disable the bypass path before using `CF-Connecting-IP` for security decisions or passing it to Turnstile.
5. Keep the primary rate limit at Cloudflare, where `ip.src` is evaluated before traffic reaches Vercel.

## 10. Vercel Web Analytics

The project includes `@vercel/analytics` in the root layout for page views and visitors. It records these custom events:

- `profile_check`
- `export_start`
- `export_success`
- `export_partial`
- `export_error`

Events never include an Instagram username, follower row, CSV content, SocialCrawl response, API key, or Turnstile token. Successful and partial export events include only operational metadata such as pages fetched, followers exported, partial state, and stop reason.

Analytics is non-critical and fails open. A tracking failure must not prevent a Profile response, consume an extra SocialCrawl request, or block CSV delivery. Confirm events appear once per action and confirm the Vercel plan supports custom events.

## 11. Waffo Dashboard webhook

Dashboard configuration is a manual deployment step; repository code cannot create it.

### Production destination

```text
URL: https://igfollowerexporter.com/api/webhooks/waffo
Environment: Production
Payload mode: Raw payload (no transformation or reserialization)
Method: POST
```

Subscribe to the event strings supported and handled by the installed Waffo SDK:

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

Create a separate TEST destination that points to the deployed Preview URL or a trusted HTTPS tunnel and select the Waffo TEST environment. Do not send TEST and Production events to a deployment configured for the other mode: the server deliberately rejects a signed event whose mode differs from `WAFFO_ENVIRONMENT`.

The route must receive the exact raw request bytes and `X-Waffo-Signature`. Do not configure a proxy, workflow, or webhook transformer that parses and reserializes JSON. Checkout access flags and any TEST allowlist apply only to checkout creation; a valid, correctly scoped webhook must still reach idempotent fulfillment.

After signature and mode verification, the signed event's Store ID must exactly match `WAFFO_STORE_ID`. A valid signature from another store is not authorized for this application's entitlements.

After configuration, verify with Waffo TEST events before Production:

1. A missing or invalid signature returns `401` and writes no billing record.
2. A correctly signed event for the wrong mode is rejected.
3. A valid `order.completed` creates one durable payment event, one order, and one grant.
4. Re-delivering the same event does not create another grant.
5. A different event describing the same order also cannot duplicate the order grant.
6. Subscription renewal, canceling, uncanceling, canceled, and past-due state transitions behave conservatively.
7. `refund.succeeded` records an append-only adjustment without erasing history; `refund.failed` records the failed lifecycle event without revoking allowance.

Do not create a real Production order as part of code verification. A real signed Production event and real payment remain a separate, explicitly authorized launch test.

## 12. Google Search Console checklist

1. Add a Domain Property for the production domain.
2. Add the provided DNS TXT verification record in Cloudflare.
3. Wait for verification and submit `https://DOMAIN/sitemap.xml`.
4. Open `https://DOMAIN/robots.txt` and confirm it references the same sitemap.
5. Use URL Inspection for `https://DOMAIN/`.
6. Confirm the user-declared canonical is the production homepage.
7. Request indexing after the deployed page is stable.
8. Validate visible content against the WebApplication structured data.
9. Validate visible FAQ answers against FAQPage structured data.
10. Monitor Core Web Vitals, especially LCP, INP, and CLS.

Google decides whether and how rich results appear. A valid FAQPage schema does not guarantee an FAQ rich result.

## 13. Bing Webmaster Tools checklist

1. Add the production site in Bing Webmaster Tools.
2. Verify ownership through a Cloudflare DNS record, or import the verified Google Search Console property when appropriate.
3. Submit `https://DOMAIN/sitemap.xml`.
4. Submit the homepage through URL Submission.
5. Review Search Performance after data becomes available.
6. Review crawl errors and blocked resources.
7. Evaluate IndexNow after normal sitemap crawling is working. Do not add an automated IndexNow service until there is a measured need and a secure key-hosting plan.

## 14. Final launch checks

- `npm run lint`
- `npm run typecheck`
- `npm test -- --run`
- `npm run build`
- Confirm `.env.local` is ignored and untracked.
- Confirm staged files and `.next` do not contain server secret values.
- Confirm `supabase/migrations/001_payment_loop.sql` was applied to the correct Supabase project without a reset.
- Confirm `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are present only in the matching server environment.
- Confirm TEST and Production Waffo Merchant IDs, Store IDs, credentials, Product IDs, webhook destinations, and Supabase projects are not mixed.
- Confirm the Production Waffo destination uses the exact URL, Production environment, Raw payload mode, and required events from section 11.
- Replay a mock or TEST order event and confirm both provider-event and business-order idempotency.
- Decide the support procedure for a customer who clears the anonymous billing cookie, and monitor the known new-browser Free-grant abuse boundary.
- Confirm Profile remains usable without Turnstile.
- Confirm export fails closed when the token is missing, invalid, expired, duplicated, or Siteverify is unavailable.
- Confirm Turnstile failure results in zero SocialCrawl Followers requests.
- Confirm `INSTAGRAM_EXPORT_MAX_PAGES` is finite and matches the approved production budget.
- Confirm actual credits still come from SocialCrawl `credits_used`.
- Confirm Cloudflare API cache bypass and both rate-limit rules are active.
- Confirm the Vercel origin bypass decision is complete.
- Confirm Vercel Analytics is enabled and the plan supports required custom events.
- Confirm `SITE_URL` and every generated public URL use the final production domain.
