-- Bullget backend foundation
-- Apply with Supabase CLI migrations. All monetary values use numeric, never float.

create extension if not exists pgcrypto;

create type public.household_role as enum ('owner', 'member');
create type public.record_visibility as enum ('shared', 'private');
create type public.transaction_kind as enum ('income', 'expense', 'transfer');
create type public.budget_period as enum ('weekly', 'monthly', 'yearly');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.household_role not null default 'member',
  can_manage_accounts boolean not null default false,
  can_manage_budgets boolean not null default false,
  can_invite_members boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  owner_user_id uuid not null references public.profiles(id),
  name text not null check (char_length(trim(name)) between 1 and 80),
  currency char(3) not null default 'RUB',
  balance numeric(14, 2) not null default 0,
  visibility public.record_visibility not null default 'shared',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, household_id),
  check (currency = upper(currency))
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid references public.households(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  kind public.transaction_kind not null check (kind <> 'transfer'),
  icon text,
  color text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (id, household_id)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  account_id uuid not null,
  category_id uuid,
  created_by uuid not null references public.profiles(id),
  kind public.transaction_kind not null,
  visibility public.record_visibility not null default 'shared',
  amount numeric(14, 2) not null check (amount > 0),
  currency char(3) not null default 'RUB',
  description text check (description is null or char_length(description) <= 500),
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (account_id, household_id) references public.accounts(id, household_id),
  foreign key (category_id) references public.categories(id),
  check (currency = upper(currency))
);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  category_id uuid references public.categories(id),
  created_by uuid not null references public.profiles(id),
  name text not null check (char_length(trim(name)) between 1 and 80),
  amount_limit numeric(14, 2) not null check (amount_limit > 0),
  currency char(3) not null default 'RUB',
  period public.budget_period not null default 'monthly',
  visibility public.record_visibility not null default 'shared',
  starts_on date not null,
  ends_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  check (currency = upper(currency))
);

create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  created_by uuid not null references public.profiles(id),
  name text not null check (char_length(trim(name)) between 1 and 100),
  target_amount numeric(14, 2) not null check (target_amount > 0),
  current_amount numeric(14, 2) not null default 0 check (current_amount >= 0),
  currency char(3) not null default 'RUB',
  visibility public.record_visibility not null default 'shared',
  target_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (currency = upper(currency))
);

create table public.recurring_transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  account_id uuid not null,
  category_id uuid references public.categories(id),
  created_by uuid not null references public.profiles(id),
  kind public.transaction_kind not null check (kind <> 'transfer'),
  visibility public.record_visibility not null default 'shared',
  amount numeric(14, 2) not null check (amount > 0),
  currency char(3) not null default 'RUB',
  description text check (description is null or char_length(description) <= 500),
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly', 'yearly')),
  next_occurrence date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (account_id, household_id) references public.accounts(id, household_id),
  check (currency = upper(currency))
);

create index transactions_household_date_idx on public.transactions (household_id, occurred_at desc);
create index transactions_account_idx on public.transactions (account_id);
create index budgets_household_idx on public.budgets (household_id, starts_on);
create index accounts_household_idx on public.accounts (household_id);
create index household_members_user_idx on public.household_members (user_id);

-- SECURITY DEFINER helpers avoid recursive RLS evaluation on household_members.
create or replace function public.is_household_member(target_household uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.household_members hm
    where hm.household_id = target_household and hm.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_household_owner(target_household uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.household_members hm
    where hm.household_id = target_household
      and hm.user_id = (select auth.uid())
      and hm.role = 'owner'
  );
$$;

create or replace function public.has_household_permission(target_household uuid, permission_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.household_members hm
    where hm.household_id = target_household
      and hm.user_id = (select auth.uid())
      and (
        hm.role = 'owner'
        or (permission_name = 'accounts' and hm.can_manage_accounts)
        or (permission_name = 'budgets' and hm.can_manage_budgets)
        or (permission_name = 'invite' and hm.can_invite_members)
      )
  );
$$;

-- Creates the user's first household and owner membership atomically.
create or replace function public.create_personal_household(household_name text default 'Мой бюджет')
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  new_household_id uuid;
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  insert into public.profiles (id)
  values (current_user_id)
  on conflict (id) do nothing;

  insert into public.households (name, created_by)
  values (household_name, current_user_id)
  returning id into new_household_id;

  insert into public.household_members (household_id, user_id, role, can_manage_accounts, can_manage_budgets, can_invite_members)
  values (new_household_id, current_user_id, 'owner', true, true, true);

  return new_household_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.savings_goals enable row level security;
alter table public.recurring_transactions enable row level security;

create policy "profiles_select_self" on public.profiles
for select to authenticated using (id = (select auth.uid()));
create policy "profiles_update_self" on public.profiles
for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "households_select_member" on public.households
for select to authenticated using (public.is_household_member(id));
create policy "households_update_owner" on public.households
for update to authenticated using (public.is_household_owner(id)) with check (public.is_household_owner(id));

create policy "members_select_household" on public.household_members
for select to authenticated using (public.is_household_member(household_id));
create policy "members_insert_owner" on public.household_members
for insert to authenticated with check (public.is_household_owner(household_id));
create policy "members_update_owner" on public.household_members
for update to authenticated using (public.is_household_owner(household_id)) with check (public.is_household_owner(household_id));
create policy "members_delete_owner" on public.household_members
for delete to authenticated using (public.is_household_owner(household_id) and user_id <> (select auth.uid()));

create policy "accounts_select_visible" on public.accounts
for select to authenticated using (
  public.is_household_member(household_id)
  and (visibility = 'shared' or owner_user_id = (select auth.uid()))
);
create policy "accounts_insert_permission" on public.accounts
for insert to authenticated with check (
  public.is_household_member(household_id)
  and owner_user_id = (select auth.uid())
  and public.has_household_permission(household_id, 'accounts')
);
create policy "accounts_update_owner_or_manager" on public.accounts
for update to authenticated using (
  public.is_household_member(household_id)
  and (owner_user_id = (select auth.uid()) or public.has_household_permission(household_id, 'accounts'))
) with check (
  public.is_household_member(household_id)
  and (owner_user_id = (select auth.uid()) or public.has_household_permission(household_id, 'accounts'))
);
create policy "accounts_delete_owner_or_manager" on public.accounts
for delete to authenticated using (
  public.is_household_member(household_id)
  and (owner_user_id = (select auth.uid()) or public.has_household_permission(household_id, 'accounts'))
);

create policy "categories_select_global_or_member" on public.categories
for select to authenticated using (household_id is null or public.is_household_member(household_id));
create policy "categories_insert_member" on public.categories
for insert to authenticated with check (
  household_id is not null and public.is_household_member(household_id) and created_by = (select auth.uid())
);
create policy "categories_update_owner" on public.categories
for update to authenticated using (household_id is not null and public.is_household_owner(household_id))
with check (household_id is not null and public.is_household_owner(household_id));
create policy "categories_delete_owner" on public.categories
for delete to authenticated using (household_id is not null and public.is_household_owner(household_id));

create policy "transactions_select_visible" on public.transactions
for select to authenticated using (
  public.is_household_member(household_id)
  and (visibility = 'shared' or created_by = (select auth.uid()))
);
create policy "transactions_insert_member" on public.transactions
for insert to authenticated with check (
  public.is_household_member(household_id) and created_by = (select auth.uid())
);
create policy "transactions_update_creator_or_owner" on public.transactions
for update to authenticated using (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
) with check (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
);
create policy "transactions_delete_creator_or_owner" on public.transactions
for delete to authenticated using (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
);

create policy "budgets_select_visible" on public.budgets
for select to authenticated using (
  public.is_household_member(household_id)
  and (visibility = 'shared' or created_by = (select auth.uid()))
);
create policy "budgets_insert_permission" on public.budgets
for insert to authenticated with check (
  public.is_household_member(household_id) and created_by = (select auth.uid())
  and public.has_household_permission(household_id, 'budgets')
);
create policy "budgets_update_permission" on public.budgets
for update to authenticated using (
  public.is_household_member(household_id)
  and public.has_household_permission(household_id, 'budgets')
) with check (
  public.is_household_member(household_id)
  and public.has_household_permission(household_id, 'budgets')
);
create policy "budgets_delete_permission" on public.budgets
for delete to authenticated using (
  public.is_household_member(household_id)
  and public.has_household_permission(household_id, 'budgets')
);

create policy "goals_select_visible" on public.savings_goals
for select to authenticated using (
  public.is_household_member(household_id)
  and (visibility = 'shared' or created_by = (select auth.uid()))
);
create policy "goals_insert_member" on public.savings_goals
for insert to authenticated with check (
  public.is_household_member(household_id) and created_by = (select auth.uid())
);
create policy "goals_update_creator_or_owner" on public.savings_goals
for update to authenticated using (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
) with check (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
);
create policy "goals_delete_creator_or_owner" on public.savings_goals
for delete to authenticated using (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
);

create policy "recurring_select_visible" on public.recurring_transactions
for select to authenticated using (
  public.is_household_member(household_id)
  and (visibility = 'shared' or created_by = (select auth.uid()))
);
create policy "recurring_insert_member" on public.recurring_transactions
for insert to authenticated with check (
  public.is_household_member(household_id) and created_by = (select auth.uid())
);
create policy "recurring_update_creator_or_owner" on public.recurring_transactions
for update to authenticated using (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
) with check (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
);
create policy "recurring_delete_creator_or_owner" on public.recurring_transactions
for delete to authenticated using (
  public.is_household_member(household_id)
  and (created_by = (select auth.uid()) or public.is_household_owner(household_id))
);

revoke all on function public.create_personal_household(text) from public;
grant execute on function public.create_personal_household(text) to authenticated;
