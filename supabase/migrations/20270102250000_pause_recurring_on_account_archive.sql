-- Pause active recurring templates when their account is archived.
-- The recurring worker already skips archived accounts, but leaving templates
-- active causes repeated failed processing attempts and stale UI state.

create or replace function public.pause_recurring_transactions_on_account_archive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_archived and not old.is_archived then
    update public.recurring_transactions rt
    set is_active = false,
        last_error = 'Регулярная операция приостановлена: связанный счёт архивирован',
        updated_at = now()
    where rt.account_id = new.id
      and rt.household_id = new.household_id
      and rt.is_active;
  end if;

  return new;
end;
$$;

revoke all on function public.pause_recurring_transactions_on_account_archive()
  from public, anon, authenticated;

drop trigger if exists pause_recurring_transactions_on_account_archive
  on public.accounts;

create trigger pause_recurring_transactions_on_account_archive
before update of is_archived on public.accounts
for each row
execute function public.pause_recurring_transactions_on_account_archive();
