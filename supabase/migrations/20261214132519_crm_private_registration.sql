-- Defense in depth for this private installation. Supabase Auth's
-- "Allow new users to sign up" must also be off. An admin can provision
-- an identity using the Admin API or issue a Supabase email invitation.
-- Existing users join a shared inbox via the upstream redemption RPC.
CREATE SCHEMA IF NOT EXISTS crm_private;
REVOKE ALL ON SCHEMA crm_private FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION crm_private.require_provisioning()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  -- The database owner runs the upstream transactional CI fixtures.
  -- Only the Auth admin can assign app_metadata, never user_metadata.
  IF current_user <> 'postgres'
     AND NEW.invited_at IS NULL
     AND (NEW.raw_app_meta_data ->> 'crm_provisioned') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Administrator provisioning required' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION crm_private.require_provisioning() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER crm_require_provisioning
BEFORE INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION crm_private.require_provisioning();
