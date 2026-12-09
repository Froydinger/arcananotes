ALTER TABLE public.notes ADD COLUMN encrypted_payload jsonb;
CREATE OR REPLACE FUNCTION public.guard_encrypted_note() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF NEW.encrypted_payload IS NOT NULL THEN
  IF NEW.encrypted_payload->>'v' IS DISTINCT FROM '1' OR jsonb_typeof(NEW.encrypted_payload->'ciphertext') IS DISTINCT FROM 'string' OR jsonb_typeof(NEW.encrypted_payload->'salt') IS DISTINCT FROM 'string' OR jsonb_typeof(NEW.encrypted_payload->'iv') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Invalid encrypted note'; END IF;
  IF NEW.title <> 'Locked note' OR coalesce(NEW.content,'') <> '' OR NEW.featured_image IS NOT NULL THEN RAISE EXCEPTION 'Encrypted notes cannot contain plain text or images'; END IF;
  IF EXISTS(SELECT 1 FROM public.shared_notes WHERE note_id=NEW.id) THEN RAISE EXCEPTION 'Remove shares before locking'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_encrypted_note BEFORE INSERT OR UPDATE ON public.notes FOR EACH ROW EXECUTE FUNCTION public.guard_encrypted_note();
CREATE OR REPLACE FUNCTION public.guard_encrypted_note_child() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 PERFORM id FROM public.notes WHERE id=NEW.note_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.notes WHERE id=NEW.note_id AND encrypted_payload IS NOT NULL) THEN RAISE EXCEPTION 'This note is encrypted'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_encrypted_note_share BEFORE INSERT OR UPDATE ON public.shared_notes FOR EACH ROW EXECUTE FUNCTION public.guard_encrypted_note_child();
CREATE TRIGGER guard_encrypted_note_checklist BEFORE INSERT OR UPDATE ON public.checklist_items FOR EACH ROW EXECUTE FUNCTION public.guard_encrypted_note_child();
CREATE TRIGGER guard_encrypted_note_ai_history BEFORE INSERT OR UPDATE ON public.note_ai_history FOR EACH ROW EXECUTE FUNCTION public.guard_encrypted_note_child();
CREATE TRIGGER guard_encrypted_note_conversation BEFORE INSERT OR UPDATE ON public.arc_conversations FOR EACH ROW WHEN (NEW.note_id IS NOT NULL) EXECUTE FUNCTION public.guard_encrypted_note_child();
CREATE OR REPLACE FUNCTION public.save_encrypted_note(p_note_id uuid, p_payload jsonb, p_expected_updated_at timestamptz) RETURNS public.notes LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n public.notes;
BEGIN
 SELECT * INTO n FROM public.notes WHERE id=p_note_id AND user_id=(select auth.uid()) AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Note not found'; END IF;
 IF n.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'Note changed elsewhere. Reopen it before saving.'; END IF;
 IF p_payload IS NULL THEN RAISE EXCEPTION 'Encrypted contents required'; END IF;
 IF n.featured_image IS NOT NULL OR coalesce(n.content,'') ~* '<(img|video|audio|iframe)' THEN RAISE EXCEPTION 'Remove images and embedded media before locking'; END IF;
 IF EXISTS(SELECT 1 FROM public.shared_notes WHERE note_id=p_note_id) THEN RAISE EXCEPTION 'Remove shares before locking'; END IF;
 DELETE FROM public.checklist_items WHERE note_id=p_note_id;
 DELETE FROM public.note_ai_history WHERE note_id=p_note_id;
 DELETE FROM public.arc_conversations WHERE note_id=p_note_id;
 UPDATE public.notes SET title='Locked note', content='', encrypted_payload=p_payload, featured_image=NULL, updated_at=now() WHERE id=p_note_id RETURNING * INTO n;
 RETURN n;
END $$;
CREATE OR REPLACE FUNCTION public.remove_note_encryption(p_note_id uuid, p_expected_updated_at timestamptz, p_title text, p_content text, p_items jsonb) RETURNS public.notes LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n public.notes;
BEGIN
 SELECT * INTO n FROM public.notes WHERE id=p_note_id AND user_id=(select auth.uid()) AND encrypted_payload IS NOT NULL AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Note not found'; END IF;
 IF n.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'Note changed elsewhere. Reopen it before saving.'; END IF;
 UPDATE public.notes SET title=coalesce(p_title,'Untitled Note'), content=coalesce(p_content,''), encrypted_payload=NULL, updated_at=now() WHERE id=p_note_id RETURNING * INTO n;
 IF n.note_type='checklist' THEN
  INSERT INTO public.checklist_items(note_id,content,completed,position) SELECT p_note_id, coalesce(item->>'content',''), coalesce((item->>'completed')::boolean,false), (ord-1)::integer FROM jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) WITH ORDINALITY AS x(item,ord);
 END IF;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.save_encrypted_note(uuid,jsonb,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_encrypted_note(uuid,jsonb,timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.remove_note_encryption(uuid,timestamptz,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_note_encryption(uuid,timestamptz,text,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.guard_encrypted_note_child() FROM PUBLIC, anon, authenticated;
