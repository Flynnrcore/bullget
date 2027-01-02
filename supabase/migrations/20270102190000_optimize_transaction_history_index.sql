-- Match the stable keyset order used by history and finance-operation pagination.
-- The previous index covered household/date filtering but not the id tie-breaker.
drop index if exists public.transactions_household_date_idx;

create index transactions_household_date_id_idx
  on public.transactions (household_id, occurred_at desc, id desc);
