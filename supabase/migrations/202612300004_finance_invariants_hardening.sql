-- Bullget: enforce immutable ownership/scope and cross-household references.
-- This migration supplements the initial RLS policies; it does not replace them.

create or replace function public.guard_finance_row_invariants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  category_household_id uuid;
  category_kind public.transaction_kind;
  account_visibility public.record_visibility;
  account_owner_id uuid;
begin
  if tg_op = 'UPDATE' then
    if tg_table_name = 'households' then
      if new.created_by is distinct from old.created_by then
        raise exception 'Household creator cannot be changed';
      end if;
    elsif tg_table_name = 'accounts' then
      if new.household_id is distinct from old.household_id
         or new.owner_user_id is distinct from old.owner_user_id then
        raise exception 'Account household and owner are immutable';
      end if;
    elsif tg_table_name = 'categories' then
      if new.household_id is distinct from old.household_id
         or new.created_by is distinct from old.created_by
         or new.kind is distinct from old.kind then
        raise exception 'Category household, creator and kind are immutable';
      end if;
    elsif tg_table_name = 'transactions' then
      if new.household_id is distinct from old.household_id
         or new.created_by is distinct from old.created_by then
        raise exception 'Transaction household and creator are immutable';
      end if;
    elsif tg_table_name = 'budgets' then
      if new.household_id is distinct from old.household_id
         or new.created_by is distinct from old.created_by then
        raise exception 'Budget household and creator are immutable';
      end if;
    elsif tg_table_name = 'savings_goals' then
      if new.household_id is distinct from old.household_id
         or new.created_by is distinct from old.created_by then
        raise exception 'Savings goal household and creator are immutable';
      end if;
    elsif tg_table_name = 'recurring_transactions' then
      if new.household_id is distinct from old.household_id
         or new.created_by is distinct from old.created_by then
        raise exception 'Recurring transaction household and creator are immutable';
      end if;
    end if;
  end if;

  if tg_table_name in ('transactions', 'budgets', 'recurring_transactions')
     and new.category_id is not null then
    select c.household_id, c.kind
      into category_household_id, category_kind
    from public.categories c
    where c.id = new.category_id;

    if not found then
      raise exception 'Category does not exist';
    end if;

    if category_household_id is not null
       and category_household_id is distinct from new.household_id then
      raise exception 'Category belongs to a different household';
    end if;

    if tg_table_name = 'transactions' then
      if new.kind = 'transfer' then
        raise exception 'Transfer transactions cannot have a category';
      end if;
      if category_kind is distinct from new.kind then
        raise exception 'Category kind must match transaction kind';
      end if;
    elsif tg_table_name = 'budgets' then
      if category_kind <> 'expense' then
        raise exception 'A budget category must be an expense category';
      end if;
    elsif tg_table_name = 'recurring_transactions' then
      if category_kind is distinct from new.kind then
        raise exception 'Category kind must match recurring transaction kind';
      end if;
    end if;
  elsif tg_table_name = 'transactions' and new.kind = 'transfer' and new.category_id is not null then
    raise exception 'Transfer transactions cannot have a category';
  end if;

  -- A transaction on a private account must itself be private and the caller
  -- must own that account. The RLS policy separately checks row visibility.
  if tg_table_name = 'transactions' then
    select a.visibility, a.owner_user_id
      into account_visibility, account_owner_id
    from public.accounts a
    where a.id = new.account_id
      and a.household_id = new.household_id;

    if not found then
      raise exception 'Account does not belong to this household';
    end if;

    if account_visibility = 'private'
       and (account_owner_id is distinct from (select auth.uid())
            or new.visibility <> 'private') then
      raise exception 'Transactions on private accounts must remain private to the account owner';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_finance_row_invariants() from public, anon, authenticated;

create trigger guard_households_invariants
before update on public.households
for each row execute function public.guard_finance_row_invariants();

create trigger guard_accounts_invariants
before update on public.accounts
for each row execute function public.guard_finance_row_invariants();

create trigger guard_categories_invariants
before update on public.categories
for each row execute function public.guard_finance_row_invariants();

create trigger guard_transactions_invariants
before insert or update on public.transactions
for each row execute function public.guard_finance_row_invariants();

create trigger guard_budgets_invariants
before insert or update on public.budgets
for each row execute function public.guard_finance_row_invariants();

create trigger guard_savings_goals_invariants
before update on public.savings_goals
for each row execute function public.guard_finance_row_invariants();

create trigger guard_recurring_transactions_invariants
before insert or update on public.recurring_transactions
for each row execute function public.guard_finance_row_invariants();

-- Keep household membership identity stable and prevent removing/demoting
-- the final owner. An owner can still promote another member to owner first.
create or replace function public.guard_household_membership_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  remaining_owners integer;
begin
  if tg_op = 'UPDATE' then
    if new.household_id is distinct from old.household_id
       or new.user_id is distinct from old.user_id
       or new.joined_at is distinct from old.joined_at then
      raise exception 'Membership identity cannot be changed';
    end if;
  end if;

  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner') then
    -- Allow cascaded cleanup if the household itself is being deleted.
    if exists (select 1 from public.households h where h.id = old.household_id) then
      -- Serialize owner-removal attempts for this household.
      perform 1
      from public.households h
      where h.id = old.household_id
      for update;

      select count(*) into remaining_owners
      from public.household_members hm
      where hm.household_id = old.household_id
        and hm.role = 'owner'
        and hm.user_id <> old.user_id;

      if remaining_owners = 0 then
        raise exception 'A household must retain at least one owner';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_household_membership_changes() from public, anon, authenticated;

create trigger guard_household_membership_changes
before update or delete on public.household_members
for each row execute function public.guard_household_membership_changes();
