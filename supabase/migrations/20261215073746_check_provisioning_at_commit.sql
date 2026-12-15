CREATE OR REPLACE FUNCTION crm_private.require_provisioning()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF current_user <> 'postgres' AND NOT EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id = NEW.id
    AND (u.invited_at IS NOT NULL OR u.raw_app_meta_data -> 'crm_provisioned' = 'true'::jsonb)
  ) THEN
    RAISE EXCEPTION 'Administrator provisioning required' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$$;
-- Check the final row after Auth has written its administrator-only metadata.
-- An unauthorized registration still rolls back in the same transaction.
DROP TRIGGER crm_require_provisioning ON auth.users;
CREATE CONSTRAINT TRIGGER crm_require_provisioning AFTER INSERT ON auth.users
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION crm_private.require_provisioning();
