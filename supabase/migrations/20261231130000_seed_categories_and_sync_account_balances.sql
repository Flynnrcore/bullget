-- Seed shared categories used by the first version of the finance entry form.
insert into public.categories (household_id, name, kind, color)
select null, seed.name, seed.kind, seed.color
from (values
  ('Развлечения', 'expense'::public.transaction_kind, '#b1360f'),
  ('Транспорт', 'expense'::public.transaction_kind, '#0369a1'),
  ('Продукты', 'expense'::public.transaction_kind, '#0a5433'),
  ('Здоровье', 'expense'::public.transaction_kind, '#be123c'),
  ('Дом', 'expense'::public.transaction_kind, '#4d7c0f'),
  ('Кафе и рестораны', 'expense'::public.transaction_kind, '#c2410c'),
  ('Покупки', 'expense'::public.transaction_kind, '#1d4ed8'),
  ('Подписки', 'expense'::public.transaction_kind, '#7c3aed'),
  ('Образование', 'expense'::public.transaction_kind, '#0f766e'),
  ('Поездки', 'expense'::public.transaction_kind, '#b45309'),
  ('Питомцы', 'expense'::public.transaction_kind, '#9333ea'),
  ('Другое', 'expense'::public.transaction_kind, '#64748b'),
  ('Зарплата', 'income'::public.transaction_kind, '#529275'),
  ('Дополнительный доход', 'income'::public.transaction_kind, '#529275'),
  ('Подарки', 'income'::public.transaction_kind, '#529275'),
  ('Другое', 'income'::public.transaction_kind, '#64748b')
) as seed(name, kind, color)
where not exists (
  select 1 from public.categories existing
  where existing.household_id is null
    and existing.name = seed.name
    and existing.kind = seed.kind
);

-- Keep account balances in sync with posted income and expense transactions.
-- Transfers are intentionally excluded until transfer semantics are implemented.
create or replace function public.apply_transaction_to_account_balance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_delta numeric(14, 2) := 0;
  new_delta numeric(14, 2) := 0;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    old_delta := case old.kind
      when 'income' then -old.amount
      when 'expense' then old.amount
      else 0
    end;

    update public.accounts
    set balance = balance + old_delta,
        updated_at = now()
    where id = old.account_id;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    new_delta := case new.kind
      when 'income' then new.amount
      when 'expense' then -new.amount
      else 0
    end;

    update public.accounts
    set balance = balance + new_delta,
        updated_at = now()
    where id = new.account_id;
    return new;
  end if;

  return old;
end;
$$;

revoke all on function public.apply_transaction_to_account_balance() from public, anon, authenticated;

create trigger apply_transaction_to_account_balance
after insert or update or delete on public.transactions
for each row execute function public.apply_transaction_to_account_balance();
