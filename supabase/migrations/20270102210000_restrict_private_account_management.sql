-- A household account manager must not be able to mutate another member's private account.
-- Owners can always manage their own accounts; delegated account permissions apply
-- only to shared accounts.
drop policy if exists "accounts_update_owner_or_manager" on public.accounts;
create policy "accounts_update_owner_or_manager"
on public.accounts
for update to authenticated
using (
  public.is_household_member(household_id)
  and (
    owner_user_id = (select auth.uid())
    or (
      visibility = 'shared'
      and public.has_household_permission(household_id, 'accounts')
    )
  )
)
with check (
  public.is_household_member(household_id)
  and (
    owner_user_id = (select auth.uid())
    or (
      visibility = 'shared'
      and public.has_household_permission(household_id, 'accounts')
    )
  )
);

drop policy if exists "accounts_delete_owner_or_manager" on public.accounts;
create policy "accounts_delete_owner_or_manager"
on public.accounts
for delete to authenticated
using (
  public.is_household_member(household_id)
  and (
    owner_user_id = (select auth.uid())
    or (
      visibility = 'shared'
      and public.has_household_permission(household_id, 'accounts')
    )
  )
);
