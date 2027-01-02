-- Server-side recurring transaction automation.
-- Each scheduled occurrence is uniquely identified to make retries safe.

alter table public.transactions
  add column if not exists recurring_transaction_id uuid,
  add column if not exists recurring_occurrence date;

alter table public.recurring_transactions
  add column if not exists last_error text,
  add column if not exists schedule_day smallint,
  add column if not exists schedule_month smallint;

update public.recurring_transactions
set schedule_day = extract(day from next_occurrence)::smallint,
    schedule_month = extract(month from next_occurrence)::smallint
where schedule_day is null or schedule_month is null;

alter table public.recurring_transactions
  alter column schedule_day set not null,
  alter column schedule_month set not null;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.recurring_transactions'::regclass
      and conname = 'recurring_schedule_day_check'
  ) then
    alter table public.recurring_transactions
      add constraint recurring_schedule_day_check check (schedule_day between 1 and 31);
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.recurring_transactions'::regclass
      and conname = 'recurring_schedule_month_check'
  ) then
    alter table public.recurring_transactions
      add constraint recurring_schedule_month_check check (schedule_month between 1 and 12);
  end if;
end;
$$;

create or replace function public.set_recurring_schedule_anchor()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.schedule_day := extract(day from new.next_occurrence)::smallint;
    new.schedule_month := extract(month from new.next_occurrence)::smallint;
  elsif pg_catalog.current_setting('bullget.recurring_worker', true) is distinct from 'on' then
    if new.next_occurrence is distinct from old.next_occurrence then
      new.schedule_day := extract(day from new.next_occurrence)::smallint;
      new.schedule_month := extract(month from new.next_occurrence)::smallint;
    else
      new.schedule_day := old.schedule_day;
      new.schedule_month := old.schedule_month;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists set_recurring_schedule_anchor on public.recurring_transactions;
create trigger set_recurring_schedule_anchor
before insert or update on public.recurring_transactions
for each row execute function public.set_recurring_schedule_anchor();
revoke all on function public.set_recurring_schedule_anchor() from public, anon, authenticated;

create or replace function public.next_recurring_occurrence(
  base_date date,
  frequency text,
  anchor_day smallint,
  anchor_month smallint
)
returns date language plpgsql immutable set search_path = ''
as $$
declare
  target_month date;
  days_in_month integer;
begin
  if frequency = 'daily' then return base_date + 1; end if;
  if frequency = 'weekly' then return base_date + 7; end if;

  if frequency = 'monthly' then
    target_month := (pg_catalog.date_trunc('month', base_date)::date + interval '1 month')::date;
  elsif frequency = 'yearly' then
    target_month := pg_catalog.make_date(
      extract(year from base_date)::integer + 1,
      anchor_month,
      1
    );
  else
    raise exception 'Unsupported recurring frequency: %', frequency;
  end if;

  days_in_month := extract(day from (target_month + interval '1 month' - interval '1 day'))::integer;
  return target_month + least(anchor_day, days_in_month) - 1;
end;
$$;
revoke all on function public.next_recurring_occurrence(date, text, smallint, smallint)
  from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.transactions'::regclass
      and conname = 'transactions_recurring_occurrence_pair_check'
  ) then
    alter table public.transactions
      add constraint transactions_recurring_occurrence_pair_check
      check (
        (recurring_transaction_id is null and recurring_occurrence is null)
        or (recurring_transaction_id is not null and recurring_occurrence is not null)
      );
  end if;
end;
$$;

create unique index if not exists transactions_recurring_occurrence_uidx
  on public.transactions (recurring_transaction_id, recurring_occurrence)
  where recurring_transaction_id is not null;

create or replace function public.guard_recurring_transaction_metadata()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.recurring_transaction_id is not null or new.recurring_occurrence is not null then
    if pg_catalog.current_setting('bullget.recurring_worker', true) is distinct from 'on'
       or new.recurring_transaction_id is null or new.recurring_occurrence is null then
      raise exception 'Recurring transaction metadata can only be set by the recurring processor';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_recurring_transaction_metadata() from public, anon, authenticated;
drop trigger if exists guard_recurring_transaction_metadata on public.transactions;
create trigger guard_recurring_transaction_metadata
before insert or update on public.transactions
for each row execute function public.guard_recurring_transaction_metadata();

create or replace function public.guard_finance_row_invariants()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  category_household_id uuid;
  category_kind public.transaction_kind;
  account_visibility public.record_visibility;
  account_owner_id uuid;
  recurring_worker boolean := pg_catalog.current_setting('bullget.recurring_worker', true) = 'on';
begin
  if tg_op = 'UPDATE' then
    if tg_table_name = 'households' then
      if new.created_by is distinct from old.created_by then raise exception 'Household creator cannot be changed'; end if;
    elsif tg_table_name = 'accounts' then
      if new.household_id is distinct from old.household_id or new.owner_user_id is distinct from old.owner_user_id then raise exception 'Account household and owner are immutable'; end if;
    elsif tg_table_name = 'categories' then
      if new.household_id is distinct from old.household_id or new.created_by is distinct from old.created_by or new.kind is distinct from old.kind then raise exception 'Category household, creator and kind are immutable'; end if;
    elsif tg_table_name = 'transactions' then
      if new.household_id is distinct from old.household_id or new.created_by is distinct from old.created_by then raise exception 'Transaction household and creator are immutable'; end if;
    elsif tg_table_name = 'budgets' then
      if new.household_id is distinct from old.household_id or new.created_by is distinct from old.created_by then raise exception 'Budget household and creator are immutable'; end if;
    elsif tg_table_name = 'savings_goals' then
      if new.household_id is distinct from old.household_id or new.created_by is distinct from old.created_by then raise exception 'Savings goal household and creator are immutable'; end if;
    elsif tg_table_name = 'recurring_transactions' then
      if new.household_id is distinct from old.household_id or new.created_by is distinct from old.created_by then raise exception 'Recurring transaction household and creator are immutable'; end if;
    end if;
  end if;

  if tg_table_name in ('transactions', 'budgets', 'recurring_transactions') and new.category_id is not null then
    select c.household_id, c.kind into category_household_id, category_kind
    from public.categories c where c.id = new.category_id;
    if not found then raise exception 'Category does not exist'; end if;
    if category_household_id is not null and category_household_id is distinct from new.household_id then raise exception 'Category belongs to a different household'; end if;

    if tg_table_name = 'transactions' then
      if new.kind = 'transfer' then raise exception 'Transfer transactions cannot have a category'; end if;
      if category_kind is distinct from new.kind then raise exception 'Category kind must match transaction kind'; end if;
    elsif tg_table_name = 'budgets' then
      if category_kind <> 'expense' then raise exception 'A budget category must be an expense category'; end if;
    elsif tg_table_name = 'recurring_transactions' then
      if category_kind is distinct from new.kind then raise exception 'Category kind must match recurring transaction kind'; end if;
    end if;
  elsif tg_table_name = 'transactions' and new.kind = 'transfer' and new.category_id is not null then
    raise exception 'Transfer transactions cannot have a category';
  end if;

  if tg_table_name = 'transactions' then
    select a.visibility, a.owner_user_id into account_visibility, account_owner_id
    from public.accounts a where a.id = new.account_id and a.household_id = new.household_id;
    if not found then raise exception 'Account does not belong to this household'; end if;

    if account_visibility = 'private' and (
      new.visibility <> 'private'
      or (account_owner_id is distinct from (select auth.uid()) and not recurring_worker)
    ) then
      raise exception 'Transactions on private accounts must remain private to the account owner';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_finance_row_invariants() from public, anon, authenticated;

create or replace function public.process_recurring_transaction(target_id uuid)
returns table (transaction_id uuid, next_occurrence date, processed boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  recurring_row public.recurring_transactions%rowtype;
  account_row public.accounts%rowtype;
  created_transaction_id uuid;
  occurrence_date date;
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

  occurrence_date := recurring_row.next_occurrence;
  if occurrence_date > current_date then
    return query select null::uuid, occurrence_date, false;
    return;
  end if;

  select * into account_row from public.accounts
  where id = recurring_row.account_id and household_id = recurring_row.household_id;
  if not found or account_row.is_archived then raise exception 'The linked account is unavailable or archived'; end if;
  if account_row.visibility = 'private' and account_row.owner_user_id <> actor_id then
    raise exception 'Only the private account owner can process this recurring transaction';
  end if;

  perform pg_catalog.set_config('bullget.recurring_worker', 'on', true);
  insert into public.transactions (
    household_id, account_id, category_id, created_by, kind, visibility,
    amount, currency, description, occurred_at, recurring_transaction_id, recurring_occurrence
  ) values (
    recurring_row.household_id, recurring_row.account_id, recurring_row.category_id,
    actor_id, recurring_row.kind,
    case when account_row.visibility = 'private' then 'private'::public.record_visibility else recurring_row.visibility end,
    recurring_row.amount, recurring_row.currency, recurring_row.description,
    occurrence_date::timestamptz, recurring_row.id, occurrence_date
  )
  on conflict (recurring_transaction_id, recurring_occurrence)
    where recurring_transaction_id is not null do nothing
  returning id into created_transaction_id;

  if created_transaction_id is null then
    select t.id into created_transaction_id from public.transactions t
    where t.recurring_transaction_id = recurring_row.id and t.recurring_occurrence = occurrence_date;
  end if;

  following_date := public.next_recurring_occurrence(
    occurrence_date, recurring_row.frequency, recurring_row.schedule_day, recurring_row.schedule_month
  );

  update public.recurring_transactions
  set next_occurrence = following_date, last_error = null, updated_at = now()
  where id = recurring_row.id;
  return query select created_transaction_id, following_date, true;
end;
$$;
revoke all on function public.process_recurring_transaction(uuid) from public, anon;
grant execute on function public.process_recurring_transaction(uuid) to authenticated;

create or replace function public.process_due_recurring_transactions()
returns table (processed integer, skipped integer)
language plpgsql security definer set search_path = ''
as $$
declare
  recurring_row public.recurring_transactions%rowtype;
  account_row public.accounts%rowtype;
  occurrence_date date;
  following_date date;
  created_transaction_id uuid;
  occurrence_count integer;
  local_processed integer;
  total_processed integer := 0;
  total_skipped integer := 0;
  error_message text;
  today_date date := current_date;
begin
  perform pg_catalog.set_config('bullget.recurring_worker', 'on', true);
  for recurring_row in
    select rt.* from public.recurring_transactions rt
    where rt.is_active and rt.next_occurrence <= today_date
    order by rt.next_occurrence, rt.id
    for update skip locked
  loop
    local_processed := 0;
    begin
      select * into account_row from public.accounts a
      where a.id = recurring_row.account_id and a.household_id = recurring_row.household_id;

      if not found or account_row.is_archived then
        update public.recurring_transactions
        set last_error = 'Связанный счёт не найден или находится в архиве', updated_at = now()
        where id = recurring_row.id;
        total_skipped := total_skipped + 1;
        continue;
      end if;

      occurrence_date := recurring_row.next_occurrence;
      occurrence_count := 0;
      while occurrence_date <= today_date and occurrence_count < 366 loop
        created_transaction_id := null;
        insert into public.transactions (
          household_id, account_id, category_id, created_by, kind, visibility,
          amount, currency, description, occurred_at, recurring_transaction_id, recurring_occurrence
        ) values (
          recurring_row.household_id, recurring_row.account_id, recurring_row.category_id,
          recurring_row.created_by, recurring_row.kind,
          case when account_row.visibility = 'private' then 'private'::public.record_visibility else recurring_row.visibility end,
          recurring_row.amount, recurring_row.currency, recurring_row.description,
          occurrence_date::timestamptz, recurring_row.id, occurrence_date
        )
        on conflict (recurring_transaction_id, recurring_occurrence)
          where recurring_transaction_id is not null do nothing
        returning id into created_transaction_id;

        if created_transaction_id is not null then local_processed := local_processed + 1; end if;
        following_date := public.next_recurring_occurrence(
          occurrence_date, recurring_row.frequency, recurring_row.schedule_day, recurring_row.schedule_month
        );
        if following_date is null or following_date <= occurrence_date then
          raise exception 'Could not calculate the next recurring occurrence';
        end if;
        occurrence_date := following_date;
        occurrence_count := occurrence_count + 1;
      end loop;

      update public.recurring_transactions
      set next_occurrence = occurrence_date, last_error = null, updated_at = now()
      where id = recurring_row.id;
      total_processed := total_processed + local_processed;
    exception when others then
      get stacked diagnostics error_message = message_text;
      update public.recurring_transactions
      set last_error = pg_catalog.left(error_message, 500), updated_at = now()
      where id = recurring_row.id;
      total_skipped := total_skipped + 1;
    end;
  end loop;
  return query select total_processed, total_skipped;
end;
$$;

revoke all on function public.process_due_recurring_transactions() from public, anon, authenticated;
grant execute on function public.process_due_recurring_transactions() to service_role;

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
select cron.unschedule(jobid) from cron.job where jobname = 'bullget-recurring-transactions';
select cron.schedule(
  'bullget-recurring-transactions',
  '10 * * * *',
  'select public.process_due_recurring_transactions();'
);
