-- Household owners may manage shared transactions, but must not be able to
-- mutate or delete another member's private transaction by guessing its UUID.
-- Private transaction rows remain manageable only by their creator.
drop policy if exists "transactions_update_creator_or_owner" on public.transactions;

create policy "transactions_update_creator_or_owner"
on public.transactions
for update to authenticated
using (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.is_household_owner(household_id)
    )
  )
  and exists (
    select 1
    from public.accounts a
    where a.id = transactions.account_id
      and a.household_id = transactions.household_id
      and (a.visibility = 'shared' or a.owner_user_id = (select auth.uid()))
  )
)
with check (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.is_household_owner(household_id)
    )
  )
  and exists (
    select 1
    from public.accounts a
    where a.id = transactions.account_id
      and a.household_id = transactions.household_id
      and (a.visibility = 'shared' or a.owner_user_id = (select auth.uid()))
      and (a.visibility = 'shared' or transactions.visibility = 'private')
  )
);

drop policy if exists "transactions_delete_creator_or_owner" on public.transactions;

create policy "transactions_delete_creator_or_owner"
on public.transactions
for delete to authenticated
using (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.is_household_owner(household_id)
    )
  )
  and exists (
    select 1
    from public.accounts a
    where a.id = transactions.account_id
      and a.household_id = transactions.household_id
      and (a.visibility = 'shared' or a.owner_user_id = (select auth.uid()))
  )
);
