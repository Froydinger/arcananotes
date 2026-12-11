CREATE OR REPLACE FUNCTION public.check_username_available_for_user(p_username text, p_user_email text)
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_existing uuid;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  SELECT up.user_id INTO v_existing FROM public.user_preferences up WHERE up.username = LOWER(TRIM(p_username));
  RETURN v_existing IS NULL OR v_existing = auth.uid();
END; $function$;
REVOKE EXECUTE ON FUNCTION public.check_username_available_for_user(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_username_available_for_user(text,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.check_identifier_exists(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_identifier_exists(text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.has_active_subscription(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_active_subscription(uuid,text) TO service_role;