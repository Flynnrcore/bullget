-- Remove all direct privileges from anonymous users.
REVOKE ALL PRIVILEGES
ON ALL TABLES IN SCHEMA public
FROM anon;

-- Restrict authenticated users to CRUD operations.
REVOKE TRUNCATE, REFERENCES, TRIGGER
ON ALL TABLES IN SCHEMA public
FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
ON ALL TABLES IN SCHEMA public
TO authenticated;

-- Profiles and households are created through SECURITY DEFINER RPC.
REVOKE INSERT, DELETE
ON TABLE public.profiles, public.households
FROM authenticated;
