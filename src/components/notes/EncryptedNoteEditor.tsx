import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DOMPurify from 'dompurify';
import { Lock, ChevronLeft, Plus, Trash2 } from 'lucide-react';
import { useNotes, Note } from '@/contexts/NoteContext';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { EncryptedNote, PrivateNote, encryptPrivateNote, unlockPrivateNote } from '@/lib/noteEncryption';
import { PinDialpad } from './PinDialpad';
import { offlineStorage } from '@/lib/offlineStorage';

export function EncryptedNoteEditor({ note }: { note: Note }) {
  const navigate = useNavigate();
  const { syncNotes, deleteNote } = useNotes();
  const [pin, setPin] = useState('');
  const [value, setValue] = useState<PrivateNote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const session = useRef<{ key: CryptoKey; payload: EncryptedNote; updatedAt: string } | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editorRef.current && value) editorRef.current.innerHTML = DOMPurify.sanitize(value.content, { FORBID_TAGS: ['img', 'video', 'audio', 'iframe'] });
  }, [!!value, note.id]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    const hide = () => { if (document.hidden && !dirty && !busy) { session.current = null; setValue(null); } };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [dirty, busy]);
  const unlock = async () => {
    setBusy(true); setError('');
    try {
      const { data, error: readError } = await supabase.from('notes').select('encrypted_payload,updated_at').eq('id', note.id).single();
      if (readError) throw readError;
      const payload = data.encrypted_payload as unknown as EncryptedNote;
      const opened = await unlockPrivateNote(note.id, payload, pin);
      session.current = { key: opened.key, payload, updatedAt: data.updated_at };
      setValue(opened.value); setPin(''); setDirty(false);
    } catch (e) { setError((e as { message?: string })?.message || 'Could not unlock note.'); }
    finally { setBusy(false); }
  };
  const currentValue = () => ({ ...value!, content: editorRef.current ? DOMPurify.sanitize(editorRef.current.innerHTML, { FORBID_TAGS: ['img', 'video', 'audio', 'iframe'] }) : value!.content });
  const save = async (remove = false, relock = false) => {
    if (!session.current || !value) return;
    setBusy(true); setError('');
    try {
      const updated = currentValue();
      const savedSession = session.current;
      if (remove) {
        const { error: saveError } = await supabase.rpc('remove_note_encryption', { p_note_id: note.id, p_expected_updated_at: savedSession.updatedAt, p_title: updated.title, p_content: updated.content, p_items: updated.items });
        if (saveError) throw saveError;
        session.current = null; await syncNotes(); return;
      }
      const payload = await encryptPrivateNote(note.id, updated, savedSession.key, savedSession.payload.salt);
      const { data, error: saveError } = await supabase.rpc('save_encrypted_note', { p_note_id: note.id, p_payload: payload, p_expected_updated_at: savedSession.updatedAt });
      if (saveError) throw saveError;
      session.current = { ...savedSession, payload, updatedAt: data.updated_at };
      await offlineStorage.deleteNote(note.id, note.user_id);
      setDirty(false);
      if (relock) { session.current = null; setValue(null); }
      await syncNotes();
    } catch (e) { setError((e as { message?: string })?.message || 'Could not save. Your edits are still here.'); }
    finally { setBusy(false); }
  };
  const back = () => { if (dirty && !window.confirm('Leave without saving your private edits?')) return; session.current = null; navigate('/home'); };
  const change = (next: PrivateNote) => { setValue(next); setDirty(true); };
  return <div className="min-h-[100dvh] md:pl-20">
    <header className="flex items-center justify-between p-4 pwa-safe-top gap-2">
      <Button variant="outline" size="icon" aria-label="Back to notes" onClick={back}><ChevronLeft className="h-5 w-5" /></Button>
      <span className="flex items-center gap-2 text-sm text-foreground"><Lock className="h-4 w-4 text-lock-gold" />Encrypted note</span>
      <AlertDialog><AlertDialogTrigger asChild><Button variant="outline" size="icon" aria-label="Delete locked note"><Trash2 className="h-4 w-4 text-destructive" /></Button></AlertDialogTrigger>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete locked note?</AlertDialogTitle><AlertDialogDescription>No PIN is needed. This permanently deletes the note and cannot be undone.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground" onClick={async () => { await deleteNote(note.id); navigate('/home'); }}>Delete Forever</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </header>
    {!value ? <section className="mx-auto max-w-sm px-5 py-12 space-y-4 text-center">
      <Lock className="h-10 w-10 mx-auto text-lock-gold" /><h1 className="text-xl font-semibold">This note is locked</h1>
      <p className="text-sm text-muted-foreground">Enter your PIN to decrypt it. Forgotten PIN? You can still delete it, but its contents cannot be recovered.</p>
      <PinDialpad value={pin} onChange={setPin} onConfirm={unlock} disabled={busy} confirmLabel="Unlock note" />
      {busy && <p role="status" className="text-sm text-muted-foreground">Decrypting…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section> : <section className="mx-auto max-w-3xl p-5 space-y-4">
      <p className="text-xs text-muted-foreground">Decrypted on this device only. Save your changes before leaving. Sharing, images, and Arc are off to keep this note private.</p>
      <Input aria-label="Private note title" className="text-lg font-semibold" value={value.title} disabled={busy} onChange={e => change({ ...value, title: e.target.value })} />
      <div key={note.id} ref={editorRef} role="textbox" aria-label="Private note content" aria-multiline="true" contentEditable={!busy} suppressContentEditableWarning className="min-h-48 rounded-xl border border-border bg-card p-4 text-foreground focus:outline-none focus:ring-2 focus:ring-ring" onInput={() => setDirty(true)} onBlur={() => { if (editorRef.current) setValue(prev => ({ ...prev!, content: editorRef.current!.innerHTML })); }} />
      {note.note_type === 'checklist' && <div className="space-y-2">{value.items.map((item, i) => <div key={i} className="flex items-center gap-2">
        <input aria-label={`Complete private item ${i + 1}`} type="checkbox" checked={item.completed} disabled={busy} onChange={e => change({ ...value, items: value.items.map((v, n) => n === i ? { ...v, completed: e.target.checked } : v) })} />
        <Input aria-label={`Private item ${i + 1}`} value={item.content} disabled={busy} onChange={e => change({ ...value, items: value.items.map((v, n) => n === i ? { ...v, content: e.target.value } : v) })} />
        <Button variant="ghost" size="icon" aria-label={`Remove private item ${i + 1}`} disabled={busy} onClick={() => change({ ...value, items: value.items.filter((_, n) => n !== i) })}><Trash2 className="h-4 w-4" /></Button>
      </div>)}<Button variant="outline" disabled={busy} onClick={() => change({ ...value, items: [...value.items, { content: '', completed: false }] })}><Plus className="h-4 w-4 mr-2" />Add private item</Button></div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => save()}>{busy ? 'Saving…' : dirty ? 'Save encrypted changes' : 'Saved encrypted'}</Button><Button variant="outline" disabled={busy} onClick={() => save(false, true)}>Save and lock</Button>
        <AlertDialog><AlertDialogTrigger asChild><Button variant="ghost" disabled={busy}>Remove PIN lock</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove PIN lock?</AlertDialogTitle><AlertDialogDescription>The note will be saved without encryption and its regular tools will be available again.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => save(true)}>Remove lock</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      </div>
    </section>}
  </div>;
}
