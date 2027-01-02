-- Persist configurable salary-cycle boundaries per household.
create table if not exists public.household_budget_period_settings (
  household_id uuid primary key references public.households(id) on delete cascade,
  first_payday smallint not null default 5 check (first_payday between 1 and 31),
  second_payday smallint not null default 20 check (second_payday between 1 and 31),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  constraint household_budget_period_settings_distinct_days check (first_payday <> second_payday)
);

alter table public.household_budget_period_settings enable row level security;

create policy "budget_period_settings_select_member"
on public.household_budget_period_settings
for select to authenticated
using (public.is_household_member(household_id));

create policy "budget_period_settings_insert_manager"
on public.household_budget_period_settings
for insert to authenticated
with check (
  public.is_household_owner(household_id)
  or exists (
    select 1 from public.household_members hm
    where hm.household_id = household_budget_period_settings.household_id
      and hm.user_id = (select auth.uid())
      and hm.can_manage_budgets = true
  )
);

create policy "budget_period_settings_update_manager"
on public.household_budget_period_settings
for update to authenticated
using (
  public.is_household_owner(household_id)
  or exists (
    select 1 from public.household_members hm
    where hm.household_id = household_budget_period_settings.household_id
      and hm.user_id = (select auth.uid())
      and hm.can_manage_budgets = true
  )
)
with check (
  public.is_household_owner(household_id)
  or exists (
    select 1 from public.household_members hm
    where hm.household_id = household_budget_period_settings.household_id
      and hm.user_id = (select auth.uid())
      and hm.can_manage_budgets = true
  )
);
