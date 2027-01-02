-- Close owner/manager override paths for private household records.
-- Private records remain manageable by their creator; delegated/owner management
-- applies only to shared budgets, goals and recurring templates.

drop policy if exists "budgets_update_permission" on public.budgets;
create policy "budgets_update_permission"
on public.budgets
for update to authenticated
using (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.has_household_permission(household_id, 'budgets')
    )
  )
)
with check (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.has_household_permission(household_id, 'budgets')
    )
  )
);

drop policy if exists "budgets_delete_permission" on public.budgets;
create policy "budgets_delete_permission"
on public.budgets
for delete to authenticated
using (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.has_household_permission(household_id, 'budgets')
    )
  )
);

drop policy if exists "goals_update_creator_or_owner" on public.savings_goals;
create policy "goals_update_creator_or_owner"
on public.savings_goals
for update to authenticated
using (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.is_household_owner(household_id)
    )
  )
)
with check (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.is_household_owner(household_id)
    )
  )
);

drop policy if exists "goals_delete_creator_or_owner" on public.savings_goals;
create policy "goals_delete_creator_or_owner"
on public.savings_goals
for delete to authenticated
using (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.is_household_owner(household_id)
    )
  )
);

drop policy if exists "recurring_update_creator_or_owner" on public.recurring_transactions;
create policy "recurring_update_creator_or_owner"
on public.recurring_transactions
for update to authenticated
using (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.is_household_owner(household_id)
    )
  )
)
with check (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.is_household_owner(household_id)
    )
  )
);

drop policy if exists "recurring_delete_creator_or_owner" on public.recurring_transactions;
create policy "recurring_delete_creator_or_owner"
on public.recurring_transactions
for delete to authenticated
using (
  public.is_household_member(household_id)
  and (
    created_by = (select auth.uid())
    or (
      visibility = 'shared'
      and public.is_household_owner(household_id)
    )
  )
);

-- Archiving a household must go through set_household_archived(), which
-- enforces the "at least one active household" invariant. Direct table UPDATE
-- previously allowed an owner to bypass that RPC and change is_archived.
revoke update on table public.households from authenticated;
grant update (name, updated_at) on table public.households to authenticated;
