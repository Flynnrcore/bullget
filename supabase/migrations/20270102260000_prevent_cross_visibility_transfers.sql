-- Transfers must not cross shared/private account boundaries.
-- Otherwise the visible balance of the shared account leaks the amount of a
-- transaction whose row is private.
create or replace function public.guard_transfer_account_invariants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  source_currency char(3);
  source_visibility public.record_visibility;
  source_owner_id uuid;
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

  select a.currency, a.visibility, a.owner_user_id
    into source_currency, source_visibility, source_owner_id
  from public.accounts a
  where a.id = new.account_id and a.household_id = new.household_id;

  if not found then
    raise exception 'Source account does not belong to this household';
  end if;

  if source_currency is distinct from new.currency then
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

  if source_visibility is distinct from target_visibility
     or new.visibility is distinct from source_visibility then
    raise exception 'Transfers between shared and private accounts are not allowed';
  end if;

  if source_visibility = 'private'
     and (source_owner_id is distinct from (select auth.uid())
          or target_owner_id is distinct from (select auth.uid())) then
    raise exception 'Private account transfers are available only to their owner';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_transfer_account_invariants() from public, anon, authenticated;
