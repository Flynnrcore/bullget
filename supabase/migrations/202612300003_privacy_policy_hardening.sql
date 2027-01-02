-- Expose household member names only within shared households and restrict member management.

drop policy if exists "profiles_select_self" on public.profiles;
create policy "profiles_select_self_or_household_member" on public.profiles
for select to authenticated using (
  id = (select auth.uid())
  or exists (
    select 1
    from public.household_members mine
    join public.household_members theirs
      on theirs.household_id = mine.household_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = profiles.id
  )
);

-- Only the household owner may alter member roles and permission flags.
drop policy if exists "members_update_owner" on public.household_members;
create policy "members_update_owner" on public.household_members
for update to authenticated
using (public.is_household_owner(household_id))
with check (public.is_household_owner(household_id));

-- Helper functions are not intended as public RPC endpoints.
revoke all on function public.is_household_member(uuid) from public, anon;
revoke all on function public.is_household_owner(uuid) from public, anon;
revoke all on function public.has_household_permission(uuid, text) from public, anon;
grant execute on function public.is_household_member(uuid) to authenticated;
grant execute on function public.is_household_owner(uuid) to authenticated;
grant execute on function public.has_household_permission(uuid, text) to authenticated;
