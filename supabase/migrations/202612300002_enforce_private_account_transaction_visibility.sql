-- Tighten privacy boundaries between private accounts and their transactions.
-- A transaction can never be more visible than the account it belongs to.

drop policy if exists "transactions_select_visible" on public.transactions;
create policy "transactions_select_visible" on public.transactions
for select to authenticated using (
  public.is_household_member(household_id)
  and (visibility = 'shared' or created_by = (select auth.uid()))
  and exists (
    select 1
    from public.accounts a
    where a.id = transactions.account_id
      and a.household_id = transactions.household_id
      and (a.visibility = 'shared' or a.owner_user_id = (select auth.uid()))
  )
);

drop policy if exists "transactions_insert_member" on public.transactions;
create policy "transactions_insert_member" on public.transactions
for insert to authenticated with check (
  public.is_household_member(household_id)
  and created_by = (select auth.uid())
  and exists (
    select 1
    from public.accounts a
    where a.id = transactions.account_id
      and a.household_id = transactions.household_id
      and (a.visibility = 'shared' or a.owner_user_id = (select auth.uid()))
      and (a.visibility = 'shared' or transactions.visibility = 'private')
  )
);

drop policy if exists "transactions_update_creator_or_owner" on public.transactions;
create policy "transactions_update_creator_or_owner" on public.transactions
for update to authenticated using (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
  and exists (
    select 1 from public.accounts a
    where a.id = transactions.account_id
      and a.household_id = transactions.household_id
      and (a.visibility = 'shared' or a.owner_user_id = (select auth.uid()))
  )
) with check (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
  and exists (
    select 1 from public.accounts a
    where a.id = transactions.account_id
      and a.household_id = transactions.household_id
      and (a.visibility = 'shared' or a.owner_user_id = (select auth.uid()))
      and (a.visibility = 'shared' or transactions.visibility = 'private')
  )
);
