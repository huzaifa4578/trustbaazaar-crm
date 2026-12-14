-- Trigger functions need no direct RPC callers.
REVOKE EXECUTE ON FUNCTION public.broadcast_recipient_aggregate_trigger(),
  public.handle_new_user(), public.notify_conversation_assigned()
  FROM PUBLIC, anon, authenticated;

-- Keep the public invitation preview. Membership changes require a session.
REVOKE EXECUTE ON FUNCTION public.is_account_member(uuid,public.account_role_enum),
  public.redeem_invitation(text), public.set_member_role(uuid,public.account_role_enum),
  public.touch_presence(text), public.transfer_account_ownership(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_account_member(uuid,public.account_role_enum),
  public.redeem_invitation(text), public.set_member_role(uuid,public.account_role_enum),
  public.touch_presence(text), public.transfer_account_ownership(uuid)
  TO authenticated;

ALTER FUNCTION public.update_ai_knowledge_documents_updated_at() SET search_path = '';
ALTER FUNCTION public.update_ai_configs_updated_at() SET search_path = '';
ALTER FUNCTION public.update_updated_at_column() SET search_path = '';
ALTER FUNCTION public._bcast_cols_for_status(text) SET search_path = '';

-- Preserve vector operators and casts in the upstream semantic search RPC.
ALTER FUNCTION public.match_ai_knowledge_semantic(uuid,text,integer)
  SET search_path = pg_catalog, public, extensions;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector'
             AND extnamespace = 'public'::regnamespace) THEN
    ALTER EXTENSION vector SET SCHEMA extensions;
  END IF;
END $$;
