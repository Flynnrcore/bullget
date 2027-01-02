-- A household can have one monthly budget per category and currency.
-- starts_on is normalized to the first day of the budget month by the UI.
create unique index budgets_monthly_category_unique_idx
  on public.budgets (household_id, category_id, currency, starts_on)
  where period = 'monthly' and category_id is not null;
