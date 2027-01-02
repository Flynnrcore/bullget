-- A category can have one custom budget per household, currency and exact date range.
create unique index if not exists budgets_custom_category_range_unique_idx
  on public.budgets (household_id, category_id, currency, starts_on, ends_on)
  where period = 'custom' and category_id is not null;
