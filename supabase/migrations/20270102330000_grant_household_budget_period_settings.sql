-- This table was created after the initial schema-wide grants migration.
-- Grant only the operations used by the client; RLS policies enforce household access.
revoke all on table public.household_budget_period_settings from anon, authenticated;
grant select, insert, update on table public.household_budget_period_settings to authenticated;
