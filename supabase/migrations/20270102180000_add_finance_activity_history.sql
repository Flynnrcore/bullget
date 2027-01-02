-- Append-only audit history for financial records and household lifecycle changes.
create table public.finance_activity_log (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  record_owner_id uuid references public.profiles(id) on delete set null,
  entity_type text not null check (entity_type in ('transaction', 'account', 'household')),
  entity_id uuid not null,
  action text not null check (action in ('created', 'updated', 'deleted', 'archived', 'restored')),
  visibility public.record_visibility not null default 'shared',
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create index finance_activity_log_household_created_idx
  on public.finance_activity_log (household_id, created_at desc, id desc);
create index finance_activity_log_entity_idx
  on public.finance_activity_log (entity_type, entity_id, created_at desc);

alter table public.finance_activity_log enable row level security;

create policy finance_activity_log_select_visible
  on public.finance_activity_log
  for select to authenticated
  using (
    public.is_household_member(household_id)
    and (visibility = 'shared' or actor_id = (select auth.uid()) or record_owner_id = (select auth.uid()))
  );

revoke all on public.finance_activity_log from anon, authenticated;
grant select on public.finance_activity_log to authenticated;

create or replace function public.capture_finance_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  before_row jsonb;
  after_row jsonb;
  row_data jsonb;
  target_household uuid;
  target_entity uuid;
  target_actor uuid;
  target_record_owner uuid;
  target_visibility public.record_visibility := 'shared';
  target_action text;
begin
  if tg_op <> 'INSERT' then
    before_row := pg_catalog.to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    after_row := pg_catalog.to_jsonb(new);
  end if;

  row_data := coalesce(after_row, before_row);
  target_household := (row_data ->> 'household_id')::uuid;
  target_entity := (row_data ->> 'id')::uuid;
  target_actor := auth.uid();

  target_record_owner := nullif(coalesce(after_row ->> 'created_by', before_row ->> 'created_by',
    after_row ->> 'owner_user_id', before_row ->> 'owner_user_id'), '')::uuid;

  if target_actor is null then
    target_actor := nullif(coalesce(after_row ->> 'created_by', before_row ->> 'created_by',
      after_row ->> 'owner_user_id', before_row ->> 'owner_user_id'), '')::uuid;
  end if;

  if tg_table_name = 'transactions' then
    target_visibility := case when coalesce(after_row ->> 'visibility', 'shared') = 'private' or coalesce(before_row ->> 'visibility', 'shared') = 'private' then 'private'::public.record_visibility else 'shared'::public.record_visibility end;
  elsif tg_table_name = 'accounts' then
    target_visibility := case when coalesce(after_row ->> 'visibility', 'shared') = 'private' or coalesce(before_row ->> 'visibility', 'shared') = 'private' then 'private'::public.record_visibility else 'shared'::public.record_visibility end;
    if tg_op = 'UPDATE' and
      coalesce((before_row ->> 'is_archived')::boolean, false) is distinct from coalesce((after_row ->> 'is_archived')::boolean, false) then
      target_action := case when (after_row ->> 'is_archived')::boolean then 'archived' else 'restored' end;
    elsif tg_op = 'UPDATE' and
      (before_row - 'balance' - 'updated_at') = (after_row - 'balance' - 'updated_at') then
      return new;
    end if;
  elsif tg_table_name = 'households' then
    target_household := target_entity;
    target_visibility := 'shared';
    if tg_op = 'UPDATE' then
      if coalesce((before_row ->> 'is_archived')::boolean, false) is distinct from coalesce((after_row ->> 'is_archived')::boolean, false) then
        target_action := case when (after_row ->> 'is_archived')::boolean then 'archived' else 'restored' end;
      elsif before_row ->> 'name' is distinct from after_row ->> 'name' then
        target_action := 'updated';
      else
        return new;
      end if;
    else
      return new;
    end if;
  end if;

  if target_action is null then
    target_action := case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
  end if;

  insert into public.finance_activity_log (
    household_id, actor_id, record_owner_id, entity_type, entity_id, action, visibility, before_data, after_data
  ) values (
    target_household, target_actor, target_record_owner,
    case tg_table_name when 'transactions' then 'transaction' when 'accounts' then 'account' when 'households' then 'household' end,
    target_entity, target_action,
    target_visibility, before_row, after_row
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.capture_finance_activity() from public, anon, authenticated;

create trigger audit_transactions
  after insert or update or delete on public.transactions
  for each row execute function public.capture_finance_activity();

create trigger audit_accounts
  after insert or update or delete on public.accounts
  for each row execute function public.capture_finance_activity();

create trigger audit_household_changes
  after update on public.households
  for each row execute function public.capture_finance_activity();
