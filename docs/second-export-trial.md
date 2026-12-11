# Second export trial

Eligible Free users enter the experiment when a verified Start export request fails because their original Free grant has been fully spent. Assignment is split 50/50 by canonical billing subject. The bonus group gets 50 rows once, expiring seven days after issue. The control group keeps the existing flow. Prior Export buyers are excluded. The usual Free IP limit still applies.

## Release

1. Verify the active database functions and apply only [migration 024](../supabase/migrations/024_second_export_trial.sql) using Supabase SQL Editor. Production has migrations applied outside the migration ledger.
2. Deploy the updated application with `SECOND_EXPORT_TRIAL_ENABLED` unset. Confirm that the existing Free, paid and Tracking flows are available.
3. Set the server environment variable `SECOND_EXPORT_TRIAL_ENABLED=true` and deploy to start the experiment. The Free Export switch must also be enabled.
4. Unset `SECOND_EXPORT_TRIAL_ENABLED` and deploy to stop issuance. Previously issued credits expire on their original schedule.

## Measurement

In PVUV, use experiment `second_export_trial_v1` and compare `export_success`, `export_partial` and verified `purchase` after exposure. Use the same seven-day observation window for both groups and wait for exposed cohorts to finish the window. Compare follower-page costs via `provider_credits` on terminal export events. Profile lookups and requests without a recorded checkpoint are outside this cost counter.
