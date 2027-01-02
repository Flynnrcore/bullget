-- Secure household invitations: only token hashes are persisted.
create table public.household_invitations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  invited_email text,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references public.profiles(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  check (invited_email is null or (char_length(invited_email) between 3 and 320 and invited_email = lower(trim(invited_email))))
);
create index household_invitations_household_idx on public.household_invitations(household_id, created_at desc);
alter table public.household_invitations enable row level security;

create or replace function public.create_household_invitation(
  target_household uuid, target_email text, target_token_hash text, target_expires_at timestamptz
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare invitation_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_household_permission(target_household, 'invite') then
    raise exception 'You do not have permission to invite members';
  end if;
  if target_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid invitation token'; end if;
  if target_expires_at <= now() or target_expires_at > now() + interval '14 days' then
    raise exception 'Invitation expiration must be within 14 days';
  end if;
  if target_email is not null and (target_email <> lower(trim(target_email)) or target_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'Invalid invitation email';
  end if;
  insert into public.household_invitations(household_id, invited_email, token_hash, created_by, expires_at)
  values (target_household, target_email, target_token_hash, auth.uid(), target_expires_at)
  returning id into invitation_id;
  return invitation_id;
end;
$$;

create or replace function public.accept_household_invitation(target_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare invitation public.household_invitations%rowtype;
  current_user_id uuid := auth.uid();
  current_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if target_token is null or target_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid invitation'; end if;
  select * into invitation from public.household_invitations
    where token_hash = encode(extensions.digest(convert_to(target_token, 'UTF8'), 'sha256'), 'hex')
    for update;
  if not found or invitation.accepted_at is not null or invitation.expires_at <= now() then
    raise exception 'Invitation is invalid, expired, or already used';
  end if;
  if invitation.invited_email is not null and invitation.invited_email <> current_email then
    raise exception 'Sign in with the email address this invitation was sent to';
  end if;
  insert into public.profiles(id) values (current_user_id) on conflict (id) do nothing;
  insert into public.household_members(household_id, user_id, role)
    values (invitation.household_id, current_user_id, 'member')
    on conflict (household_id, user_id) do nothing;
  update public.household_invitations set accepted_at = now() where id = invitation.id;
  return invitation.household_id;
end;
$$;

create or replace function public.revoke_household_invitation(target_invitation uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.household_invitations hi
  where hi.id = target_invitation
    and public.has_household_permission(hi.household_id, 'invite');
  if not found then raise exception 'Invitation not found or permission denied'; end if;
end;
$$;

revoke all on function public.create_household_invitation(uuid, text, text, timestamptz) from public, anon;
revoke all on function public.accept_household_invitation(text) from public, anon;
revoke all on function public.revoke_household_invitation(uuid) from public, anon;
grant execute on function public.create_household_invitation(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.accept_household_invitation(text) to authenticated;
grant execute on function public.revoke_household_invitation(uuid) to authenticated;
