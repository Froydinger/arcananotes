CREATE OR REPLACE FUNCTION public.link_shared_notes_on_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.email_confirmed_at IS NULL THEN RETURN NEW; END IF;
  UPDATE public.shared_notes SET shared_with_user_id = NEW.id, updated_at = now()
  WHERE shared_with_email = lower(NEW.email) AND shared_with_user_id IS NULL;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS link_shared_notes_on_email_confirm ON auth.users;
CREATE TRIGGER link_shared_notes_on_email_confirm
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
  EXECUTE FUNCTION public.link_shared_notes_on_signup();

DROP POLICY IF EXISTS "Users can update shares they own" ON public.shared_notes;
CREATE POLICY "Users can update shares they own" ON public.shared_notes FOR UPDATE TO authenticated
  USING ((select auth.uid()) = owner_id)
  WITH CHECK ((select auth.uid()) = owner_id AND EXISTS (SELECT 1 FROM public.notes WHERE notes.id = shared_notes.note_id AND notes.user_id = (select auth.uid())));

REVOKE EXECUTE ON FUNCTION public.get_user_by_identifier(text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_by_identifier(text) TO service_role;