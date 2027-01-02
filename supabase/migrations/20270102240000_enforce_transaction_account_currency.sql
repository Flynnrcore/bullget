-- Every transaction (not only transfers) must use the currency of its source account.
-- Otherwise a client could label an expense in another currency while the balance
-- trigger still subtracts the raw amount from the source account.

create or replace function public.guard_transaction_source_currency()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_currency char(3);
begin
  select a.currency
    into account_currency
  from public.accounts a
  where a.id = new.account_id
    and a.household_id = new.household_id;

  if not found then
    raise exception 'Счёт операции не принадлежит этому бюджету';
  end if;

  if account_currency is distinct from new.currency then
    raise exception 'Валюта операции должна совпадать с валютой счёта';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_transaction_source_currency()
  from public, anon, authenticated;

drop trigger if exists guard_transaction_source_currency
  on public.transactions;

create trigger guard_transaction_source_currency
before insert or update of account_id, household_id, currency
on public.transactions
for each row
execute function public.guard_transaction_source_currency();
