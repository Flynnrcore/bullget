-- Serialize household archive requests per user so concurrent requests cannot
-- archive two remaining active budgets at the same time.
create or replace function public.set_household_archived(target_household uuid, archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_household_owner(target_household) then
    raise exception 'Only household owner can archive this budget';
  end if;

  if archived then
    -- The invariant is per user, so all of this user's archive attempts must
    -- acquire the same transaction-scoped lock before counting active budgets.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(current_user_id::text, 1)
    );

    if exists (
      select 1
      from public.household_members hm
      where hm.household_id = target_household
        and hm.user_id = current_user_id
    ) and (
      select count(*)
      from public.household_members hm
      where hm.user_id = current_user_id
        and hm.household_id in (
          select h.id
          from public.households h
          where not h.is_archived
        )
    ) <= 1 then
      raise exception 'Нельзя архивировать последний активный бюджет';
    end if;
  end if;

  update public.households
  set is_archived = archived,
      archived_at = case when archived then pg_catalog.now() else null end,
      updated_at = pg_catalog.now()
  where id = target_household;
end;
$$;

revoke all on function public.set_household_archived(uuid, boolean) from public, anon;
grant execute on function public.set_household_archived(uuid, boolean) to authenticated;
