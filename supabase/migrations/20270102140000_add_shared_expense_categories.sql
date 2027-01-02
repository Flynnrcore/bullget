-- Add three commonly used shared expense categories for every household.
-- The unique check makes this migration safe for databases where a category
-- may already have been created manually.
insert into public.categories (household_id, name, kind, color)
select null, seed.name, 'expense'::public.transaction_kind, seed.color
from (values
  ('Маркетплейсы', '#7c3aed'),
  ('Незапланированные траты', '#b45309'),
  ('Хобби', '#0f766e')
) as seed(name, color)
where not exists (
  select 1
  from public.categories existing
  where existing.household_id is null
    and existing.name = seed.name
    and existing.kind = 'expense'::public.transaction_kind
);
