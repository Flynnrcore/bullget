-- Account balances are derived from the initial balance and transaction history.
-- Authenticated clients may create accounts with an initial balance, but must
-- never be able to overwrite the calculated balance through UPDATE.
revoke update on table public.accounts from authenticated;

-- Keep only the account fields currently editable through the client.
-- Balance changes remain available to SECURITY DEFINER transaction triggers.
grant update (name, visibility, is_archived, updated_at)
on table public.accounts
to authenticated;
