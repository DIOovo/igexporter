# Production deployment guide

This guide prepares IG Exporter for the intended request path:

```text
Visitor
  -> Cloudflare DNS, WAF, rate limiting, cache rules, and Turnstile
  -> Vercel
  -> Next.js Route Handlers
  -> SocialCrawl
```

No dashboard, DNS, indexing, or production deployment action is completed by repository code. Complete every manual checklist below before launch.

## 1. Production prerequisites

- A GitHub repository containing this project.
- A Vercel account and project.
- A production domain managed in Cloudflare.
- A Cloudflare Turnstile widget for the production hostname.
- A SocialCrawl key with a known credit budget.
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
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Public | Renders the Cloudflare Turnstile widget |
| `TURNSTILE_SECRET_KEY` | Server only | Validates Turnstile tokens through Siteverify |
| `WAFFO_ENVIRONMENT` | Server only | Explicit `prod` marker for Production checkout and webhook verification |
| `WAFFO_MERCHANT_ID` | Server only | Waffo Production merchant identifier |
| `WAFFO_PRIVATE_KEY` | Server only | RSA private key used by the Waffo SDK to sign requests |
| `WAFFO_PRODUCT_ID_19` | Server only | Starter Export Pack Production Product ID |
| `WAFFO_PRODUCT_ID_39` | Server only | Advanced Export Pack Production Product ID |
| `WAFFO_PRODUCT_ID_SUBSCRIPTION_29` | Server only | Pro Monthly Production Product ID |

Vercel Web Analytics does not require an additional environment variable for the standard Vercel integration. The `NEXT_PUBLIC_TURNSTILE_SITE_KEY` value is embedded at build time, so redeploy after changing it.

Production `SITE_URL` must look like `https://example.com`, with the final canonical hostname. Production builds fail when it is missing or still uses a placeholder hostname.

Waffo Production also requires `WAFFO_ENVIRONMENT=prod`. The application uses this marker to reject the local test plan and select the Production webhook verification key. It does not override the environment bound to the Waffo credential, so verify that the Merchant ID and private key were created in the Waffo Production Console.

## 3. Vercel setup

1. Push the repository to a private or public GitHub repository. Confirm `.env.local` is absent from the repository and commit history.
2. In Vercel, select **Add New Project**, import the GitHub repository, and choose the intended team.
3. Confirm Vercel detects **Next.js**. Do not change the framework or output directory.
4. Keep the install command as `npm install` and the build command as `npm run build` unless the project settings already use equivalent defaults.
5. Add every environment variable from section 2 before the first production build. Never paste a server secret into a `NEXT_PUBLIC_` variable.
6. In the Vercel project, enable Web Analytics. Confirm the selected plan supports custom events if `profile_check` and export events are required in the dashboard.
7. Create a production deployment and inspect build logs for configuration errors. Do not expose environment values in logs.
8. Add the final domain under **Project Settings -> Domains**. If Cloudflare remains the authoritative DNS provider, add the exact DNS records requested by Vercel in Cloudflare rather than using Vercel DNS commands.
9. Confirm Vercel provisions a valid TLS certificate and the production deployment responds only over HTTPS.
10. Decide how the public `*.vercel.app` deployment URL is protected. Cloudflare WAF rules apply only to traffic passing through the Cloudflare hostname. Use an available Vercel Firewall or Deployment Protection control, or another verified origin-access policy, so attackers cannot bypass Cloudflare rate limits through the Vercel URL.

After deployment, check:

```text
https://DOMAIN/
https://DOMAIN/robots.txt
https://DOMAIN/sitemap.xml
```

Inspect the rendered HTML and confirm canonical, `og:url`, WebApplication URL, FAQPage data, sitemap URLs, and robots sitemap all use the same production origin.

## 4. Cloudflare DNS and proxy

1. Add the production domain to Cloudflare and complete zone activation.
2. Add the domain to the Vercel project before creating DNS records.
3. Use the DNS targets shown by Vercel for the apex and selected `www` hostname. Do not guess targets because Vercel can provide project-specific records.
4. Enable the Cloudflare proxy for the public production hostname after Vercel verifies the domain.
5. Use Full (strict) SSL/TLS after both Cloudflare and Vercel certificates are valid.
6. Select one canonical hostname. Redirect the alternate hostname to it and set `SITE_URL` to the canonical HTTPS origin.
7. Verify the Vercel origin cannot be used as an unprotected alternative to the Cloudflare hostname.

## 5. Cloudflare Turnstile

1. In Cloudflare, create a Turnstile widget named for the production export flow.
2. Restrict allowed hostnames to the production hostname. Use a separate widget for localhost or preview testing.
3. Choose the managed widget mode unless product testing demonstrates a reason to use another mode.
4. Copy the Site Key to `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in Vercel.
5. Copy the Secret Key to `TURNSTILE_SECRET_KEY` in Vercel. It must never appear in client code or a public environment variable.
6. Redeploy because the public Site Key is embedded during the build.
7. Complete a Profile check and confirm the widget appears only after a public profile is ready.
8. Confirm Start Export remains disabled until verification succeeds.
9. Submit an invalid or expired token against the application Route and confirm the response fails without a SocialCrawl Followers request.
10. Monitor Turnstile validation results after launch and rotate keys if exposure is suspected.

The application validates the token action as `instagram_export`. Tokens are single-use and expire after five minutes. The client clears tokens after use, errors, expiration, timeout, and handle changes.

The server currently omits optional `remoteip` from Siteverify because the complete Cloudflare to Vercel trust chain has not been verified in production. If it is later added, first confirm that only Cloudflare can reach the relevant origin and that `CF-Connecting-IP` cannot be spoofed through an alternate origin URL.

## 6. Cloudflare WAF and rate limiting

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

Prefer a normal block response for these JSON/CSV endpoints. An interactive WAF challenge can return HTML to `fetch()` and create confusing application errors. Turnstile already provides the intentional challenge in the export UI.

After launch, review legitimate user failures, source distribution, bot traffic, SocialCrawl credit spend, and export duration. Adjust both thresholds and mitigation time based on real traffic and false-positive rates.

Add WAF rules for known attack patterns only after observing traffic. Do not block verified search engine crawling of public SEO pages. The API rules should match the exact POST paths and should not apply to `/`, `/robots.txt`, or `/sitemap.xml`.

## 7. Cloudflare cache rules

Create a Cache Rule with the following behavior:

```text
When URI Path starts with /api/
Then Cache eligibility = Bypass cache
```

Place this rule before any broad Cache Everything rule. Never override origin `no-store` headers for API responses. Both application Routes already return `Cache-Control`, `CDN-Cache-Control`, and `Vercel-CDN-Cache-Control` values that prohibit storage, but the explicit Cloudflare bypass rule is required as defense in depth.

Verify both endpoints return a dynamic or bypass cache status. Repeat the export with separate browser sessions and confirm no previous CSV can be returned from an edge cache.

## 8. Real visitor IP verification

Cloudflare normally sends `CF-Connecting-IP` to the origin, while Vercel may add its own forwarding headers. Before trusting an IP header inside application code:

1. Send a request through the production Cloudflare hostname.
2. Use restricted Vercel logs or temporary presence-only diagnostics to confirm which headers arrive. Do not log full IP values unless the privacy policy and retention settings allow it.
3. Send the same request to any public Vercel deployment hostname and determine whether client-supplied Cloudflare headers can be spoofed there.
4. Protect or disable the bypass path before using `CF-Connecting-IP` for security decisions or passing it to Turnstile.
5. Keep the primary rate limit at Cloudflare, where `ip.src` is evaluated before traffic reaches Vercel.

## 9. Vercel Web Analytics

The project includes `@vercel/analytics` in the root layout for page views and visitors. It records these custom events:

- `profile_check`
- `export_start`
- `export_success`
- `export_partial`
- `export_error`

Events never include an Instagram username, follower row, CSV content, SocialCrawl response, API key, or Turnstile token. Successful and partial export events include only operational metadata such as pages fetched, followers exported, partial state, and stop reason.

Analytics is non-critical and fails open. A tracking failure must not prevent a Profile response, consume an extra SocialCrawl request, or block CSV delivery. Confirm events appear once per action and confirm the Vercel plan supports custom events.

## 10. Google Search Console checklist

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

## 11. Bing Webmaster Tools checklist

1. Add the production site in Bing Webmaster Tools.
2. Verify ownership through a Cloudflare DNS record, or import the verified Google Search Console property when appropriate.
3. Submit `https://DOMAIN/sitemap.xml`.
4. Submit the homepage through URL Submission.
5. Review Search Performance after data becomes available.
6. Review crawl errors and blocked resources.
7. Evaluate IndexNow after normal sitemap crawling is working. Do not add an automated IndexNow service until there is a measured need and a secure key-hosting plan.

## 12. Final launch checks

- `npm run lint`
- `npm run typecheck`
- `npm test -- --run`
- `npm run build`
- Confirm `.env.local` is ignored and untracked.
- Confirm staged files and `.next` do not contain server secret values.
- Confirm Profile remains usable without Turnstile.
- Confirm export fails closed when the token is missing, invalid, expired, duplicated, or Siteverify is unavailable.
- Confirm Turnstile failure results in zero SocialCrawl Followers requests.
- Confirm `INSTAGRAM_EXPORT_MAX_PAGES` is finite and matches the approved production budget.
- Confirm actual credits still come from SocialCrawl `credits_used`.
- Confirm Cloudflare API cache bypass and both rate-limit rules are active.
- Confirm the Vercel origin bypass decision is complete.
- Confirm Vercel Analytics is enabled and the plan supports required custom events.
- Confirm `SITE_URL` and every generated public URL use the final production domain.
