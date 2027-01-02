-- Multiple household budgets, archiving, and safe creation.
alter table public.households
  add column if not exists is_archived boolean not null default false,
  add column if not exists archived_at timestamptz;

create index if not exists households_active_idx
  on public.households (created_by, is_archived);

create or replace function public.create_household(target_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  new_household_id uuid;
  normalized_name text := nullif(pg_catalog.btrim(target_name), '');
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if normalized_name is null or pg_catalog.char_length(normalized_name) > 80 then
    raise exception 'Название бюджета должно содержать от 1 до 80 символов';
  end if;

  insert into public.profiles (id)
  values (current_user_id)
  on conflict (id) do nothing;

  insert into public.households (name, created_by)
  values (normalized_name, current_user_id)
  returning id into new_household_id;

  insert into public.household_members
    (household_id, user_id, role, can_manage_accounts, can_manage_budgets, can_invite_members)
  values (new_household_id, current_user_id, 'owner', true, true, true);

  return new_household_id;
end;
$$;

revoke all on function public.create_household(text) from public;
grant execute on function public.create_household(text) to authenticated;

create or replace function public.set_household_archived(target_household uuid, archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;
  if not public.is_household_owner(target_household) then
    raise exception 'Only household owner can archive this budget';
  end if;
  if archived and exists (
    select 1 from public.household_members hm
    where hm.household_id = target_household and hm.user_id = (select auth.uid())
  ) and (
    select count(*) from public.household_members hm
    where hm.user_id = (select auth.uid())
      and hm.household_id in (select h.id from public.households h where not h.is_archived)
  ) <= 1 then
    raise exception 'Нельзя архивировать последний активный бюджет';
  end if;

  update public.households
  set is_archived = archived,
      archived_at = case when archived then pg_catalog.now() else null end,
      updated_at = pg_catalog.now()
  where id = target_household;
end;
$$;

revoke all on function public.set_household_archived(uuid, boolean) from public;
grant execute on function public.set_household_archived(uuid, boolean) to authenticated;
