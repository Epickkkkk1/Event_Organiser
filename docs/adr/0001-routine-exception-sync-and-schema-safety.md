---
Status: accepted
---

# 0001. Routine Exception Propagation and Fail-Loud Schema Safety

Account Routines stay snapshotted into per-event `recurring_rules` so each Event keeps independent per-slot overrides and confirmed Events stay historically frozen. When a User adds or removes a date-level Routine Exception (`YYYY-MM-DD`) in Account, the server propagates that date-level exception set to matching `recurring_rules` on the User's active `polling` Events—matched by normalized schedule signature (`label + days + startMin + endMin`) so no new database column is needed—while preserving event-specific `YYYY-MM-DD|min` slot exceptions and leaving `confirmed` Events untouched. Separately, the repository must fail loudly when a required schema column (such as `user_routines.exceptions_json`) is missing in Supabase rather than silently stripping the column and returning success.

## Considered Options

- **Add a `source_routine_id` foreign-key column on `recurring_rules`**: Keeps event copies linked across routine renames or time changes, but rejected for now to avoid introducing another schema migration on deployments that already experienced schema drift.
- **Keep the silent column-stripping fallback in the Supabase repository**: Rejected because catching missing-column errors and retrying without `exceptions_json` returned `200 OK` ("Saved & synced") while silently discarding every Routine Exception.

## Consequences

- Renaming an Account Routine or editing its weekly hours/days does not retroactively relink older event snapshots (clicking "Import saved routines" inside an Event still merges matching routines and adds new ones).
- Deployments missing `user_routines.exceptions_json` fail immediately with an actionable error telling the operator to run `supabase/schema.sql` rather than losing user edits silently.
