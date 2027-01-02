-- Prevent account visibility changes from exposing balances affected by
-- transactions or recurring templates that remain private/shared under the
-- previous visibility. Also preserve transfer visibility compatibility.
create or replace function public.guard_account_visibility_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.visibility is not distinct from old.visibility then
    return new;
  end if;

  if new.visibility = 'private'
     and new.owner_user_id is distinct from (select auth.uid()) then
    raise exception 'Только владелец счёта может сделать его личным';
  end if;

  if exists (
    select 1
    from public.transactions t
    where t.household_id = new.household_id
      and t.visibility is distinct from new.visibility
      and (
        t.account_id = new.id
        or t.transfer_to_account_id = new.id
      )
  ) then
    raise exception 'Сначала измените видимость операций, связанных со счётом';
  end if;

  if exists (
    select 1
    from public.recurring_transactions rt
    where rt.household_id = new.household_id
      and rt.account_id = new.id
      and (
        rt.visibility is distinct from new.visibility
        or (
          new.visibility = 'private'
          and rt.created_by is distinct from new.owner_user_id
        )
      )
  ) then
    raise exception 'Сначала измените или отключите регулярные операции, связанные со счётом';
  end if;

  if exists (
    select 1
    from public.transactions t
    join public.accounts source_account
      on source_account.id = t.account_id
     and source_account.household_id = t.household_id
    join public.accounts target_account
      on target_account.id = t.transfer_to_account_id
     and target_account.household_id = t.household_id
    where t.household_id = new.household_id
      and t.kind = 'transfer'
      and (
        (t.account_id = new.id and target_account.visibility is distinct from new.visibility)
        or
        (t.transfer_to_account_id = new.id and source_account.visibility is distinct from new.visibility)
      )
  ) then
    raise exception 'Нельзя изменить видимость счёта: связанный перевод соединяет счета с разным уровнем доступа';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_account_visibility_history()
  from public, anon, authenticated;

drop trigger if exists guard_account_visibility_history
  on public.accounts;

create trigger guard_account_visibility_history
before update of visibility on public.accounts
for each row
execute function public.guard_account_visibility_history();
