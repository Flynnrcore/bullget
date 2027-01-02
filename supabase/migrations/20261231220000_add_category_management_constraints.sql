-- Prevent duplicate custom categories within the same household.
-- Global seed categories remain independent and may share names with custom ones.
create unique index if not exists categories_household_kind_name_uidx
on public.categories (household_id, kind, lower(trim(name)))
where household_id is not null;
