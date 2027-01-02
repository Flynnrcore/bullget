create or replace function public.process_recurring_transaction(target_id uuid)
returns table (transaction_id uuid, next_occurrence date, processed boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  recurring_row public.recurring_transactions%rowtype;
  account_row public.accounts%rowtype;
  created_transaction_id uuid;
  following_date date;
  actor_id uuid := (select auth.uid());
begin
  if actor_id is null then raise exception 'Authentication required'; end if;

  select * into recurring_row from public.recurring_transactions where id = target_id for update;
  if not found then raise exception 'Recurring transaction not found'; end if;
  if not public.is_household_member(recurring_row.household_id)
     or (recurring_row.created_by <> actor_id and not public.is_household_owner(recurring_row.household_id)) then
    raise exception 'Not allowed to process this recurring transaction';
  end if;
  if not recurring_row.is_active then raise exception 'Recurring transaction is paused'; end if;

  if recurring_row.next_occurrence > current_date then
    return query select null::uuid, recurring_row.next_occurrence, false;
    return;
  end if;

  select * into account_row from public.accounts
  where id = recurring_row.account_id and household_id = recurring_row.household_id;
  if not found or account_row.is_archived then
    raise exception 'The linked account is unavailable or archived';
  end if;

  insert into public.transactions (
    household_id, account_id, category_id, created_by, kind, visibility,
    amount, currency, description, occurred_at
  ) values (
    recurring_row.household_id, recurring_row.account_id, recurring_row.category_id,
    actor_id, recurring_row.kind,
    case when account_row.visibility = 'private' then 'private'::public.record_visibility else recurring_row.visibility end,
    recurring_row.amount, recurring_row.currency, recurring_row.description,
    recurring_row.next_occurrence::timestamptz
  ) returning id into created_transaction_id;

  following_date := case recurring_row.frequency
    when 'daily' then (recurring_row.next_occurrence + interval '1 day')::date
    when 'weekly' then (recurring_row.next_occurrence + interval '1 week')::date
    when 'monthly' then (recurring_row.next_occurrence + interval '1 month')::date
    when 'yearly' then (recurring_row.next_occurrence + interval '1 year')::date
  end;

  update public.recurring_transactions
  set next_occurrence = following_date, updated_at = now()
  where id = recurring_row.id;

  return query select created_transaction_id, following_date, true;
end;
$$;

revoke all on function public.process_recurring_transaction(uuid) from public;
grant execute on function public.process_recurring_transaction(uuid) to authenticated;
