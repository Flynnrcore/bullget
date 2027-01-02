-- Link a savings goal to one dedicated account. The goal progress then
-- follows that account's balance, including all transaction-triggered changes.
alter table public.savings_goals
  add column account_id uuid;

alter table public.savings_goals
  add constraint savings_goals_account_household_fk
  foreign key (account_id, household_id)
  references public.accounts (id, household_id);

create unique index savings_goals_account_unique
  on public.savings_goals (account_id)
  where account_id is not null;

create index savings_goals_household_account_idx
  on public.savings_goals (household_id, account_id)
  where account_id is not null;

-- A linked account is dedicated to this goal. Shared goals can only use shared
-- accounts, so linking never leaks a private account balance to household members.
create or replace function public.sync_savings_goal_from_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  linked_balance numeric(14, 2);
  linked_currency char(3);
  linked_visibility public.record_visibility;
  linked_archived boolean;
begin
  if new.account_id is null then
    return new;
  end if;

  select a.balance, a.currency, a.visibility, a.is_archived
    into linked_balance, linked_currency, linked_visibility, linked_archived
  from public.accounts a
  where a.id = new.account_id
    and a.household_id = new.household_id;

  if not found then
    raise exception 'Linked account does not belong to this household';
  end if;

  if linked_archived then
    raise exception 'Archived accounts cannot be linked to savings goals';
  end if;

  if linked_currency is distinct from new.currency then
    raise exception 'Savings goal currency must match the linked account currency';
  end if;

  if new.visibility = 'shared' and linked_visibility <> 'shared' then
    raise exception 'A shared savings goal cannot use a private account';
  end if;

  -- Account balance may be negative (overdraft); goal progress cannot be.
  new.current_amount := greatest(linked_balance, 0);
  return new;
end;
$$;

revoke all on function public.sync_savings_goal_from_account()
  from public, anon, authenticated;

create trigger sync_savings_goal_on_link
before insert or update of account_id, household_id, currency, visibility, current_amount
on public.savings_goals
for each row
execute function public.sync_savings_goal_from_account();

-- Keep linked goal progress in sync whenever transaction triggers change
-- an account balance (income, expense, transfer, edit or deletion).
create or replace function public.sync_linked_savings_goals_after_balance_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.balance is distinct from old.balance then
    update public.savings_goals sg
    set current_amount = greatest(new.balance, 0),
        updated_at = now()
    where sg.account_id = new.id
      and sg.household_id = new.household_id;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_linked_savings_goals_after_balance_change()
  from public, anon, authenticated;

create trigger sync_linked_savings_goals_after_account_balance_change
after update of balance on public.accounts
for each row
execute function public.sync_linked_savings_goals_after_balance_change();


-- Preserve the assumptions of an active, household-visible dedicated account.
-- A linked account cannot be made private or archived while the goal is linked.
create or replace function public.guard_linked_savings_goal_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  linked_goal_visibility public.record_visibility;
begin
  select sg.visibility into linked_goal_visibility
  from public.savings_goals sg
  where sg.account_id = new.id
    and sg.household_id = new.household_id
  limit 1;

  if not found then
    return new;
  end if;

  if new.is_archived then
    raise exception 'Unlink this account from its savings goal before archiving it';
  end if;

  if linked_goal_visibility = 'shared' and new.visibility = 'private' then
    raise exception 'Unlink this account from its shared savings goal before making it private';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_linked_savings_goal_account()
  from public, anon, authenticated;

create trigger guard_linked_savings_goal_account_changes
before update of visibility, is_archived on public.accounts
for each row
execute function public.guard_linked_savings_goal_account();
