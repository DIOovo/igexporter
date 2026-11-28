# PVUV observation

Production site: `u5rUJwf8` / igfollowerexporter.com. Three independent configurations:

- The public `f.js` browser script is installed once in the root layout. It records visits, sources, browser/device, page behavior and custom UI events. It contains no token.
- The local `pvuv_igexporter` MCP connection lets the AI read this site's reports and maintain funnels. Its token is never bundled or committed.
- Production Vercel variables `PVUV_SITE` and `PVUV_INGEST_TOKEN` let the backend report results. This is a separate ingest-only credential; the AI token is not used by the application.

## Events and identity

Browser events cover profile checks/results/errors, export attempts, preview/upgrade actions, pricing and checkout intent, plus follower tracker, unfollower tracker and following viewer entry points. Server events cover created export jobs, processing, complete/partial/failed/canceled outcomes, authorized CSV responses, tracker results and checkout creation.

`csv_download_click` records activation of the result card's download link. `csv_download` records the download endpoint successfully returning the CSV.

The existing anonymous billing identity is hashed before analytics receives it. `/api/analytics/identity` resolves an existing billing cookie, requires a same-origin POST, returns only the hash, and does not create an identity for a new page visitor. Checkout metadata may carry the validated PVUV visitor ID so verified payments can be linked. There is no invented signup or login conversion.

No Instagram handles, follower rows, CSV content, provider payloads, billing bearer cookies, verification tokens or API secrets are sent in custom event payloads. Automatic SDK file-download tracking is disabled; CSV events represent an authorized server response, not proof the file was saved to disk. UI properties use an allowlist.

`igexporter_analytics_optout=1` disables browser/request-level reporting and is carried into checkout metadata. Background export/snapshot results retain the opaque billing hash because jobs do not store visitor consent metadata; this cookie is an internal QA exclusion, not a complete privacy consent system.

## Money

Only the verified Waffo webhook explicitly opts into payment reporting, after fulfillment and processed-event persistence succeed. Debug replay and ordinary callers do not opt in. Processed webhook duplicates may retry delivery with the same event ID.

`purchase` requires a successful production charge. One-time purchases deduplicate by provider order ID; recurring charges require a stable payment ID. Subscription activation/renewal status alone does not count as revenue. Amounts come from signed provider `total` (or `amount`), in display USD units; they are gross paid, not profit. Refund confirmation is separate and does not invent a refund amount. Configured internal/test emails, test/e2e prefixes and enabled test-price overrides are excluded.

## Saved funnels

All eight use ordered steps, a seven-day conversion window and clean traffic:

1. 账号查询到CSV下载 — validated profile → export → complete or partial result → CSV.
2. 导出完成质量 — created → processing → complete; partial and failure shown as side outcomes.
3. 部分导出后查看预览并升级 — partial → preview → upgrade → pricing → checkout → paid.
4. 定价页到真实付款 — pricing → plan click → checkout → verified payment.
5. 粉丝追踪使用与下载 — entry → query result → CSV.
6. 取关追踪基线到结果下载 — start → baseline → comparison → CSV.
7. 关注列表查看到CSV下载 — entry → profile check → start → unlocked result → CSV.
8. CSV 已生成到下载成功 — complete or partial export → download click → authorized CSV response.

Terminal export and payment events use stable IDs. Some tracker/viewer response events count each successful request. Analytics is best effort: at most two 1.5-second delivery attempts, and a failure never rolls back a payment or export. There is no durable outbox or historical backfill, so prolonged outages can leave gaps. Older visits cannot acquire events retroactively.

## Validation

Unit/integration coverage verifies payment fulfillment ordering, signed charge semantics, duplicate handling, retries, privacy filtering, export outcomes and test-payment exclusions. Type checking, lint and production builds run before release. An empty authenticated ingest batch validates the production token without fabricating conversions. Browser smoke checks visit pages without invoking paid Instagram lookups or real payments. A real export/payment observation still requires actual usage after deployment.
