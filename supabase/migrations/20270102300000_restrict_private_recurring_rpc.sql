-- A household owner may process shared recurring templates, but must not
-- trigger another member's private template by guessing its UUID.
create or replace function public.process_recurring_transaction(target_id uuid)
returns table (transaction_id uuid, next_occurrence date, processed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  recurring_row public.recurring_transactions%rowtype;
  account_row public.accounts%rowtype;
  created_transaction_id uuid;
  occurrence_date date;
  following_date date;
  actor_id uuid := (select auth.uid());
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;

  select * into recurring_row
  from public.recurring_transactions
  where id = target_id
  for update;

  if not found then
    raise exception 'Recurring transaction not found';
  end if;

  if not public.is_household_member(recurring_row.household_id)
     or (
       recurring_row.created_by <> actor_id
       and (
         recurring_row.visibility = 'private'
         or not public.is_household_owner(recurring_row.household_id)
       )
     ) then
    raise exception 'Not allowed to process this recurring transaction';
  end if;

  if not recurring_row.is_active then
    raise exception 'Recurring transaction is paused';
  end if;

  occurrence_date := recurring_row.next_occurrence;
  if occurrence_date > current_date then
    return query select null::uuid, occurrence_date, false;
    return;
  end if;

  select * into account_row
  from public.accounts
  where id = recurring_row.account_id
    and household_id = recurring_row.household_id;

  if not found or account_row.is_archived then
    raise exception 'The linked account is unavailable or archived';
  end if;

  if account_row.visibility = 'private'
     and account_row.owner_user_id <> actor_id then
    raise exception 'Only the private account owner can process this recurring transaction';
  end if;

  perform pg_catalog.set_config('bullget.recurring_worker', 'on', true);

  insert into public.transactions (
    household_id, account_id, category_id, created_by, kind, visibility,
    amount, currency, description, occurred_at,
    recurring_transaction_id, recurring_occurrence
  ) values (
    recurring_row.household_id, recurring_row.account_id, recurring_row.category_id,
    actor_id, recurring_row.kind,
    case
      when account_row.visibility = 'private'
        then 'private'::public.record_visibility
      else recurring_row.visibility
    end,
    recurring_row.amount, recurring_row.currency, recurring_row.description,
    occurrence_date::timestamptz, recurring_row.id, occurrence_date
  )
  on conflict (recurring_transaction_id, recurring_occurrence)
    where recurring_transaction_id is not null
  do nothing
  returning id into created_transaction_id;

  if created_transaction_id is null then
    select t.id into created_transaction_id
    from public.transactions t
    where t.recurring_transaction_id = recurring_row.id
      and t.recurring_occurrence = occurrence_date;
  end if;

  following_date := public.next_recurring_occurrence(
    occurrence_date,
    recurring_row.frequency,
    recurring_row.schedule_day,
    recurring_row.schedule_month
  );

  update public.recurring_transactions
  set next_occurrence = following_date,
      last_error = null,
      updated_at = now()
  where id = recurring_row.id;

  return query select created_transaction_id, following_date, true;
end;
$$;

revoke all on function public.process_recurring_transaction(uuid) from public, anon;
grant execute on function public.process_recurring_transaction(uuid) to authenticated;
