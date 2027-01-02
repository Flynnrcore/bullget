-- Accounts with financial history are archived instead of deleted.
alter table public.accounts
  add column is_archived boolean not null default false;

create index accounts_household_active_idx
  on public.accounts (household_id, created_at)
  where is_archived = false;

-- Archived accounts remain readable for history, but cannot be used by new
-- transactions, transfers or recurring transactions.
create or replace function public.guard_active_account_references()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  source_archived boolean;
  target_archived boolean;
begin
  if tg_table_name = 'transactions' then
    select a.is_archived into source_archived
    from public.accounts a
    where a.id = new.account_id and a.household_id = new.household_id;

    if not found then
      raise exception 'Account does not belong to this household';
    end if;
    if source_archived then
      raise exception 'Archived accounts cannot be used for new transactions';
    end if;

    if new.transfer_to_account_id is not null then
      select a.is_archived into target_archived
      from public.accounts a
      where a.id = new.transfer_to_account_id and a.household_id = new.household_id;

      if not found then
        raise exception 'Destination account does not belong to this household';
      end if;
      if target_archived then
        raise exception 'Archived accounts cannot receive transfers';
      end if;
    end if;
  elsif tg_table_name = 'recurring_transactions' then
    select a.is_archived into source_archived
    from public.accounts a
    where a.id = new.account_id and a.household_id = new.household_id;

    if not found then
      raise exception 'Account does not belong to this household';
    end if;
    if source_archived then
      raise exception 'Archived accounts cannot be used for recurring transactions';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_active_account_references() from public, anon, authenticated;

create trigger guard_active_account_transactions
before insert or update on public.transactions
for each row execute function public.guard_active_account_references();

create trigger guard_active_account_recurring_transactions
before insert or update on public.recurring_transactions
for each row execute function public.guard_active_account_references();
