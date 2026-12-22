# AGENTS.md

## Scope and precedence

This file defines the long-term development rules for the entire `igexporter` repository. Read it before every development phase and before modifying code.

- Inspect the existing project structure before making changes.
- Read `package.json`, the Next.js configuration, the TypeScript configuration, and all relevant existing code before implementation.
- Preserve valid existing behavior and reuse existing components and utilities wherever practical.
- If a request conflicts with working code or these rules, preserve the working behavior when possible and clearly report the conflict and the decision made.
- Do not create business code during a rules-only phase.

## Product definition

Build an **Instagram follower export tool**. A user enters an Instagram username without the leading `@`, reviews the account and export cost, explicitly confirms the export, and can ultimately download the resulting public follower data as CSV.

Primary use cases:

- Influencer marketing
- Competitor analysis

Export only fields that SocialCrawl actually returns. Expected useful fields include `username`, `avatar`, and follower count where available, plus other real public fields present in the API response. Never fabricate, infer, or silently synthesize follower fields that the API did not return.

## SEO requirement

The single primary SEO keyword is exactly:

`ig follower export tool`

Do not replace, broaden, or rename this primary keyword without an explicit product decision. Core SEO pages must center their title, H1, page copy, meta description, FAQ, and structured data on this phrase while remaining accurate and readable.

## Fixed technical architecture

Use the following stack:

- Next.js
- App Router
- Tailwind CSS
- Cloudflare Workers with OpenNext
- Serverless Functions implemented through server-side Next.js route handlers/API routes

Do not switch frameworks or deployment targets. Do not add a database, authentication, login, or user registration unless explicitly requested in a later phase.

## SocialCrawl integration and secret handling

SocialCrawl base URL:

`https://www.socialcrawl.dev/v1`

The effective endpoints are:

- Profile: `GET https://www.socialcrawl.dev/v1/instagram/profile?handle={username}`
- Followers: `GET https://www.socialcrawl.dev/v1/instagram/followers?handle={username}&cursor={cursor}`

Avoid accidentally duplicating `/v1` when composing URLs.

Every SocialCrawl request must be made on the server and include the header:

`x-api-key: <value of SOCIALCRAWL_API_KEY>`

`SOCIALCRAWL_API_KEY` is server-only. It must never:

- Be hard-coded in source code
- Use a `NEXT_PUBLIC_` environment variable
- Appear in client components or the client bundle
- Be placed in a request URL or query string
- Be returned in errors, logs, responses, or exposed to the browser in any other way
- Be sent by browser code directly to SocialCrawl

The browser may call this application's server-side endpoints only. Those endpoints are responsible for calling SocialCrawl.

## Response contract

Handle SocialCrawl responses using this envelope shape:

```json
{
  "success": true,
  "data": {},
  "credits_used": 0,
  "credits_remaining": 0,
  "pagination": {}
}
```

Treat the actual SocialCrawl response as the source of truth. Validate and narrow unknown external data at the server boundary. Do not invent undocumented fields or assume an unverified nested shape. Preserve explicit failure handling for unsuccessful responses, malformed data, missing pagination fields, rate limits, and upstream errors without leaking secrets.

## Mandatory cost-control workflow

The cost-control sequence is a hard business invariant:

1. Normalize and validate the submitted username. The user-facing input is a username without `@`.
2. Call the Profile API first. This costs 1 credit.
3. Show the exact follower count returned by the profile response as `共 N 个粉丝`.
4. Show an estimated followers-export cost as `预计导出消耗 X credits` before fetching any follower page.
5. Only after an explicit user action labeled `开始导出` may the server begin calling the Followers API.

Never fetch followers merely because the user entered or submitted a username. Never merge profile lookup and followers export into an automatically chained operation that bypasses explicit confirmation.

Cost facts:

- Profile API: 1 credit per request
- Followers API: 5 credits per page

Estimate followers-export credits from the expected number of Followers API pages and the 5-credit page cost. Base page-count calculations only on a page size that is documented by SocialCrawl or verified from real responses; do not invent a page size. The estimate must also respect the configured `maxPages` cap and must be clearly presented as an estimate.

## Followers pagination and export limit

Followers pagination must use only the values returned by SocialCrawl:

- Continue only when `pagination.has_more === true`.
- Use the returned `pagination.next_cursor` unchanged for the next request.
- Stop immediately when `pagination.has_more === false`.
- Never generate, edit, decode, increment, infer, or replace a cursor with a page number.
- If `has_more` is true but a usable `next_cursor` is absent, stop safely and surface an upstream-response error rather than guessing.

Every export must enforce an explicit `maxPages` limit. Keep the authoritative limit in server-side export logic, validate any related input, and do not rely on the browser to enforce it. Before each followers request, enforce the equivalent of:

`currentPage < maxPages`

Stop once the limit is reached even if SocialCrawl still returns `pagination.has_more === true`. The implementation must make it clear to the user when results were truncated by this safety limit. Do not silently remove, bypass, or set an unbounded value for `maxPages`.

## Data and CSV rules

- Export public information only.
- Include only fields supported by actual SocialCrawl responses.
- Do not derive or fabricate missing follower counts or other profile/follower properties.
- Define CSV columns from validated real fields and handle missing optional values explicitly.
- Escape CSV values correctly and protect spreadsheet consumers from formula injection when CSV work is implemented.

## Production abuse protection

- `POST /api/instagram/export` must validate a Cloudflare Turnstile token on the server before reading SocialCrawl export configuration or calling the Followers API.
- A missing, invalid, expired, duplicated, timed-out, or unverifiable token must fail closed and result in zero SocialCrawl Followers requests.
- `TURNSTILE_SECRET_KEY` is server-only. Only `NEXT_PUBLIC_TURNSTILE_SITE_KEY` may be exposed to the browser.
- Profile lookup remains available without Turnstile. Export is the higher-cost protected action.
- Production rate limiting belongs at the Cloudflare edge. Do not use a process-local `Map` as the only rate limiter, and do not add Redis or a database without explicit approval.
- Never cache `/api/instagram/*` responses at Cloudflare or in the browser. An export CSV must not be reusable across visitors.
- Analytics is non-critical and must fail open. Never include Instagram handles, follower data, CSV content, SocialCrawl responses, API keys, or Turnstile tokens in analytics events.

## Change discipline

For every later development phase:

1. Read this file first.
2. Inspect the current repository and relevant configuration/code before editing.
3. Make the smallest coherent change that satisfies the requested phase.
4. Reuse existing working code rather than duplicating behavior.
5. Do not change the fixed stack or SocialCrawl API contract without explicit instruction.
6. Do not bypass the profile → cost display → explicit confirmation → followers export flow.
7. Keep all secrets and SocialCrawl calls server-side.
8. Use real API fields only.
9. After changes, run the relevant available checks, including lint, typecheck, tests, and/or production build in proportion to the change.
10. Report validation results, relevant limitations, and any conflict with existing code in the final handoff.

## Out-of-scope defaults

Unless a later instruction explicitly changes scope, do not add:

- A database
- Login, authentication, or registration
- Background scraping outside the approved SocialCrawl flow
- Direct client-side SocialCrawl requests
- Alternative Instagram APIs or scraping providers
- Unrequested infrastructure or framework replacements

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
