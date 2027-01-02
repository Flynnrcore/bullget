-- Allow budget plans for arbitrary date ranges (e.g. salary-to-salary periods).
alter type public.budget_period add value if not exists 'custom';
