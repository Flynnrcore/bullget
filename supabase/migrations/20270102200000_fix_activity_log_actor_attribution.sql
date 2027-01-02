-- Preserve the distinction between the user who owns a record and the actor
-- who performed the change. Scheduled jobs have no auth.uid() and should appear
-- as "Система" in the activity feed instead of being attributed to created_by.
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

  if tg_table_name = 'transactions' then
    target_visibility := case
      when coalesce(after_row ->> 'visibility', 'shared') = 'private'
        or coalesce(before_row ->> 'visibility', 'shared') = 'private'
      then 'private'::public.record_visibility
      else 'shared'::public.record_visibility
    end;
  elsif tg_table_name = 'accounts' then
    target_visibility := case
      when coalesce(after_row ->> 'visibility', 'shared') = 'private'
        or coalesce(before_row ->> 'visibility', 'shared') = 'private'
      then 'private'::public.record_visibility
      else 'shared'::public.record_visibility
    end;

    if tg_op = 'UPDATE' and
      coalesce((before_row ->> 'is_archived')::boolean, false)
        is distinct from coalesce((after_row ->> 'is_archived')::boolean, false) then
      target_action := case when (after_row ->> 'is_archived')::boolean then 'archived' else 'restored' end;
    elsif tg_op = 'UPDATE' and
      (before_row - 'balance' - 'updated_at') = (after_row - 'balance' - 'updated_at') then
      return new;
    end if;
  elsif tg_table_name = 'households' then
    target_household := target_entity;
    target_visibility := 'shared';

    if tg_op = 'UPDATE' then
      if coalesce((before_row ->> 'is_archived')::boolean, false)
        is distinct from coalesce((after_row ->> 'is_archived')::boolean, false) then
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
    target_action := case tg_op
      when 'INSERT' then 'created'
      when 'UPDATE' then 'updated'
      else 'deleted'
    end;
  end if;

  insert into public.finance_activity_log (
    household_id, actor_id, record_owner_id, entity_type, entity_id, action,
    visibility, before_data, after_data
  ) values (
    target_household, target_actor, target_record_owner,
    case tg_table_name
      when 'transactions' then 'transaction'
      when 'accounts' then 'account'
      when 'households' then 'household'
    end,
    target_entity, target_action, target_visibility, before_row, after_row
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
