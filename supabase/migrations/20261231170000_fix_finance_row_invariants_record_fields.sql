-- Avoid accessing table-specific NEW fields from a trigger shared by
-- tables with different row shapes (for example accounts has no category_id).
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

  -- Only access category_id/kind on tables that actually have these columns.
  if tg_table_name = 'transactions' then
    if new.category_id is not null then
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

      if new.kind = 'transfer' then
        raise exception 'Transfer transactions cannot have a category';
      end if;
      if category_kind is distinct from new.kind then
        raise exception 'Category kind must match transaction kind';
      end if;
    end if;

    -- A transaction on a private account must itself be private and the caller
    -- must own that account. The RLS policy separately checks row visibility.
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

  elsif tg_table_name = 'budgets' then
    if new.category_id is not null then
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

      if category_kind <> 'expense' then
        raise exception 'A budget category must be an expense category';
      end if;
    end if;

  elsif tg_table_name = 'recurring_transactions' then
    if new.category_id is not null then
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

      if category_kind is distinct from new.kind then
        raise exception 'Category kind must match recurring transaction kind';
      end if;
    end if;
  end if;

  return new;
end;
$$;
