-- Model an account-to-account transfer as one transaction with two accounts.
alter table public.transactions
  add column transfer_to_account_id uuid;

alter table public.transactions
  add constraint transactions_transfer_to_account_fk
  foreign key (transfer_to_account_id, household_id)
  references public.accounts(id, household_id);

create index transactions_transfer_to_account_idx
  on public.transactions (transfer_to_account_id)
  where transfer_to_account_id is not null;

alter table public.transactions
  add constraint transactions_transfer_account_check
  check (
    (kind = 'transfer'
      and transfer_to_account_id is not null
      and transfer_to_account_id <> account_id
      and category_id is null)
    or
    (kind <> 'transfer' and transfer_to_account_id is null)
  );

create or replace function public.guard_transfer_account_invariants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  source_currency char(3);
  target_currency char(3);
  target_visibility public.record_visibility;
  target_owner_id uuid;
begin
  if new.kind <> 'transfer' then
    if new.transfer_to_account_id is not null then
      raise exception 'Only transfer transactions can have a destination account';
    end if;
    return new;
  end if;

  if new.category_id is not null then
    raise exception 'Transfer transactions cannot have a category';
  end if;

  if new.transfer_to_account_id is null
     or new.transfer_to_account_id = new.account_id then
    raise exception 'A transfer must have two different accounts';
  end if;

  select a.currency into source_currency
  from public.accounts a
  where a.id = new.account_id and a.household_id = new.household_id;

  if not found or source_currency is distinct from new.currency then
    raise exception 'Transaction currency must match the source account';
  end if;

  select a.currency, a.visibility, a.owner_user_id
    into target_currency, target_visibility, target_owner_id
  from public.accounts a
  where a.id = new.transfer_to_account_id
    and a.household_id = new.household_id;

  if not found then
    raise exception 'Destination account does not belong to this household';
  end if;

  if target_currency is distinct from new.currency then
    raise exception 'Transfers between accounts with different currencies are not supported';
  end if;

  if target_visibility = 'private'
     and (target_owner_id is distinct from (select auth.uid())
          or new.visibility <> 'private') then
    raise exception 'Transfers to private accounts must remain private to the account owner';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_transfer_account_invariants() from public, anon, authenticated;

create trigger guard_transfer_account_invariants
before insert or update on public.transactions
for each row execute function public.guard_transfer_account_invariants();

-- Reverse the previous effect and apply the new one on INSERT/UPDATE/DELETE.
-- Lock all affected accounts in a stable order to avoid transfer deadlocks.
create or replace function public.apply_transaction_to_account_balance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_account_ids uuid[] := array[]::uuid[];
begin
  if tg_op in ('UPDATE', 'DELETE') then
    affected_account_ids := array_append(affected_account_ids, old.account_id);
    if old.transfer_to_account_id is not null then
      affected_account_ids := array_append(affected_account_ids, old.transfer_to_account_id);
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    affected_account_ids := array_append(affected_account_ids, new.account_id);
    if new.transfer_to_account_id is not null then
      affected_account_ids := array_append(affected_account_ids, new.transfer_to_account_id);
    end if;
  end if;

  perform 1
  from public.accounts a
  where a.id = any(affected_account_ids)
  order by a.id
  for update;

  if tg_op in ('UPDATE', 'DELETE') then
    if old.kind = 'income' then
      update public.accounts
      set balance = balance - old.amount, updated_at = now()
      where id = old.account_id;
    elsif old.kind = 'expense' then
      update public.accounts
      set balance = balance + old.amount, updated_at = now()
      where id = old.account_id;
    elsif old.kind = 'transfer' then
      update public.accounts
      set balance = balance + old.amount, updated_at = now()
      where id = old.account_id;

      update public.accounts
      set balance = balance - old.amount, updated_at = now()
      where id = old.transfer_to_account_id;
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    if new.kind = 'income' then
      update public.accounts
      set balance = balance + new.amount, updated_at = now()
      where id = new.account_id;
    elsif new.kind = 'expense' then
      update public.accounts
      set balance = balance - new.amount, updated_at = now()
      where id = new.account_id;
    elsif new.kind = 'transfer' then
      update public.accounts
      set balance = balance - new.amount, updated_at = now()
      where id = new.account_id;

      update public.accounts
      set balance = balance + new.amount, updated_at = now()
      where id = new.transfer_to_account_id;
    end if;
    return new;
  end if;

  return old;
end;
$$;

revoke all on function public.apply_transaction_to_account_balance() from public, anon, authenticated;
