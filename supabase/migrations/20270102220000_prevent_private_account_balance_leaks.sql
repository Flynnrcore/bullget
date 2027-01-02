-- A private savings goal may only expose the balance of an account owned
-- by the user who created that goal. Otherwise a guessed account UUID could
-- be used to read another household member's private balance through the goal.
create or replace function public.sync_savings_goal_from_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  linked_balance numeric(14, 2);
  linked_currency char(3);
  linked_visibility public.record_visibility;
  linked_owner_id uuid;
  linked_archived boolean;
begin
  if new.account_id is null then
    return new;
  end if;

  select a.balance, a.currency, a.visibility, a.owner_user_id, a.is_archived
    into linked_balance, linked_currency, linked_visibility, linked_owner_id, linked_archived
  from public.accounts a
  where a.id = new.account_id
    and a.household_id = new.household_id;

  if not found then
    raise exception 'Linked account does not belong to this household';
  end if;

  if linked_archived then
    raise exception 'Archived accounts cannot be linked to savings goals';
  end if;

  if linked_currency is distinct from new.currency then
    raise exception 'Savings goal currency must match the linked account currency';
  end if;

  if new.visibility = 'shared' and linked_visibility <> 'shared' then
    raise exception 'A shared savings goal cannot use a private account';
  end if;

  if linked_visibility = 'private' and linked_owner_id is distinct from new.created_by then
    raise exception 'A private savings goal can only use an account owned by its creator';
  end if;

  new.current_amount := greatest(linked_balance, 0);
  return new;
end;
$$;
