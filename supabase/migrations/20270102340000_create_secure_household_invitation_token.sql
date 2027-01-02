-- Generate invitation tokens on the server so mobile clients do not need
-- to implement cryptographic hashing or persist raw tokens.
create or replace function public.create_household_invitation_token(
  target_household uuid,
  target_email text,
  target_expires_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw_token text := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  token_hash text := pg_catalog.encode(
    extensions.digest(pg_catalog.convert_to(raw_token, 'UTF8'), 'sha256'),
    'hex'
  );
begin
  perform public.create_household_invitation(
    target_household,
    target_email,
    token_hash,
    target_expires_at
  );

  return raw_token;
end;
$$;

revoke all on function public.create_household_invitation_token(uuid, text, timestamptz)
  from public, anon;
grant execute on function public.create_household_invitation_token(uuid, text, timestamptz)
  to authenticated;
