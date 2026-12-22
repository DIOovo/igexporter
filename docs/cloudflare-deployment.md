# Deploy IG Exporter to Cloudflare Workers

Next.js runs on Workers through OpenNext. The production browser origin, Supabase project, Waffo merchant, Turnstile widget and public paths stay the same. The existing Supabase Cron job continues to call the weekly tracking route on the production hostname. Leave that schedule in place and avoid adding a second trigger.

## Build and preview

```sh
npm ci
npm test
npm run typecheck
npm run lint
npm run build:cloudflare
npm run preview:cloudflare
```

The Worker sets the canonical production URL and uses Cloudflare's connection IP for the free export limit. Use test values in an ignored local environment file when testing services. Keep production credentials out of both the build and the preview Worker. A remote smoke deployment can use `npx wrangler deploy --env preview --autoconfig=false`. Preview has no production service bindings or custom domain.

## Production cutover

1. Copy the existing production runtime settings to the Worker. Use the same Supabase project, billing identity and IP HMAC secrets, Waffo store and product IDs, Turnstile keys and feature flag values. Keep secret values in Worker secrets. Preserve the existing cron authentication by using the secret already configured in Supabase Vault when weekly tracking is active. Recover non-exportable credentials from their original provider or issue replacements with the same scope.
2. Production disables the `workers.dev` URL and uses the [Worker route](https://developers.cloudflare.com/workers/configuration/routing/routes/) `igfollowerexporter.com/*`. The proxied apex A record uses Cloudflare's [originless placeholder](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/) `192.0.2.0`. Leave the zone's email records in place.
3. On the production hostname, verify the public pages, canonical URLs, Turnstile configuration, profile and export flow, billing status, Waffo signed webhook and purchase recovery. Confirm `/api/*` bypasses cache and the existing Supabase Cron receives a successful response. PVUV, Plausible, and Google Analytics continue to receive their existing events. Server-side PVUV requires the production site and ingest token. Workers Builds includes the source commit in PVUV's release label.

## Deployments and rollback

Connect `DIOovo/igexporter` to Cloudflare Workers Builds under the production Worker's settings. Use `main` as the production branch and the repository root as the build directory. Use `npm test && npm run lint && npm run build:cloudflare` to build and `npm run deploy:cloudflare` to deploy. Disable automatic previews for non-production branches.

For a manual production release, build with `npm run build:cloudflare` and run `npm run deploy:cloudflare`. The deploy command preserves the existing runtime settings.

To roll back, select a previous healthy Worker version in **Deployments** and use **Rollback**. Verify the production URLs and payment webhook afterwards. The DNS record and Worker route stay in place during a version rollback.

Do not apply database migrations or change the payment callback URLs during this hosting move.
