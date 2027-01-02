-- Enforce account ownership, visibility and currency invariants on recurring templates.
-- The recurring worker runs with elevated privileges, so these checks must be
-- applied when a template is created/changed, not only when it is processed.

update public.recurring_transactions rt
set is_active = false,
    last_error = 'Регулярная операция отключена: проверьте счёт, валюту и права доступа',
    updated_at = now()
from public.accounts a
where a.id = rt.account_id
  and a.household_id = rt.household_id
  and (
    a.is_archived
    or a.currency is distinct from rt.currency
    or (
      a.visibility = 'private'
      and (
        a.owner_user_id is distinct from rt.created_by
        or rt.visibility <> 'private'
      )
    )
  );

create or replace function public.guard_recurring_account_invariants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  linked_currency char(3);
  linked_visibility public.record_visibility;
  linked_owner_id uuid;
  linked_archived boolean;
begin
  select a.currency, a.visibility, a.owner_user_id, a.is_archived
    into linked_currency, linked_visibility, linked_owner_id, linked_archived
  from public.accounts a
  where a.id = new.account_id
    and a.household_id = new.household_id;

  if not found then
    raise exception 'Счёт регулярной операции не принадлежит этому бюджету';
  end if;

  if linked_archived then
    raise exception 'Нельзя создать регулярную операцию для архивного счёта';
  end if;

  if linked_currency is distinct from new.currency then
    raise exception 'Валюта регулярной операции должна совпадать с валютой счёта';
  end if;

  if linked_visibility = 'private'
     and (
       linked_owner_id is distinct from new.created_by
       or new.visibility <> 'private'
     ) then
    raise exception 'Личный счёт может использоваться только владельцем в личной регулярной операции';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_recurring_account_invariants()
  from public, anon, authenticated;

drop trigger if exists guard_recurring_account_invariants
  on public.recurring_transactions;

create trigger guard_recurring_account_invariants
before insert or update of account_id, household_id, created_by, currency, visibility
on public.recurring_transactions
for each row
execute function public.guard_recurring_account_invariants();

-- Do not allow changing a shared account to private while a recurring template
-- still exposes it to the household or belongs to another member.
create or replace function public.guard_account_recurring_compatibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.visibility = 'private'
     and exists (
       select 1
       from public.recurring_transactions rt
       where rt.account_id = new.id
         and rt.household_id = new.household_id
         and (
           rt.created_by is distinct from new.owner_user_id
           or rt.visibility <> 'private'
         )
     ) then
    raise exception 'Сначала отключите или измените регулярные операции, связанные с этим счётом';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_account_recurring_compatibility()
  from public, anon, authenticated;

drop trigger if exists guard_account_recurring_compatibility
  on public.accounts;

create trigger guard_account_recurring_compatibility
before update of visibility on public.accounts
for each row
execute function public.guard_account_recurring_compatibility();
