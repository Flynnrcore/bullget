-- Make household bootstrap safe when auth and the household provider initialize concurrently.
create or replace function public.create_personal_household(household_name text default 'Мой бюджет')
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  new_household_id uuid;
  existing_household_id uuid;
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(current_user_id::text, 0));

  select hm.household_id into existing_household_id
  from public.household_members hm
  where hm.user_id = current_user_id
  order by hm.joined_at asc
  limit 1;

  if existing_household_id is not null then
    return existing_household_id;
  end if;

  insert into public.profiles (id)
  values (current_user_id)
  on conflict (id) do nothing;

  insert into public.households (name, created_by)
  values (household_name, current_user_id)
  returning id into new_household_id;

  insert into public.household_members (household_id, user_id, role, can_manage_accounts, can_manage_budgets, can_invite_members)
  values (new_household_id, current_user_id, 'owner', true, true, true)
  on conflict (household_id, user_id) do nothing;

  return new_household_id;
end;
$$;
