import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, LockOpen, ChevronLeft, Redo2, Trash, Undo2 } from 'lucide-react';
import { useNotes, type Note } from '@/contexts/NoteContext';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { type EncryptedNote, type PrivateNote, encryptPrivateNote, unlockPrivateNote } from '@/lib/noteEncryption';
import { sanitizePrivateNoteContent } from '@/lib/sanitization';
import { PinDialpad } from './PinDialpad';
import { useUndoRedo } from '@/hooks/useUndoRedo';
import { noteButtonClass, noteHeaderClass } from './noteChrome';
import NoteEditor from './NoteEditor';
import ChecklistEditor from './ChecklistEditor';
import { ArcPanel } from './ArcPanel';
import { NoteMobileActions, type NoteMobileAction } from './NoteMobileActions';
import { NoteMobileDock } from '@/components/layout/NoteMobileDock';
import type { AppNavigationPath } from '@/components/layout/navigationItems';

type Action = 'save' | 'lock' | 'leave' | 'remove';

export function EncryptedNoteEditor({ note, aiEnabled = true }: { note: Note; aiEnabled?: boolean }) {
  const navigate = useNavigate();
  const { syncNotes, deleteNote } = useNotes();
  const [pin, setPin] = useState('');
  const [seed, setSeed] = useState<PrivateNote | null>(null);
  const [arcDraft, setArcDraft] = useState<PrivateNote | null>(null);
  const [editorVersion, setEditorVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'saved' | 'pending' | 'saving' | 'failed'>('saved');
  const [error, setError] = useState('');
  const [removeOpen, setRemoveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const session = useRef<{ key: CryptoKey; payload: EncryptedNote; updatedAt: string } | null>(null);
  const draft = useRef<PrivateNote | null>(null);
  const dirty = useRef(false);
  const active = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const operation = useRef<Promise<boolean> | null>(null);
  const terminal = useRef(false);
  // Only in-memory history, cleared together with the unlocked session.
  const { pushSnapshot, undo, redo, canUndo, canRedo, clearHistory } = useUndoRedo('', '');

  const clearSession = useCallback(() => {
    clearTimeout(timer.current);
    session.current = null;
    draft.current = null;
    dirty.current = false;
    clearHistory();
    setSeed(null);
    setArcDraft(null);
    setStatus('saved');
    setError('');
  }, [clearHistory]);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      clearTimeout(timer.current);
      session.current = null;
      draft.current = null;
    };
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const persist = useCallback(() => {
    if (operation.current) return operation.current;
    const current = session.current;
    const value = draft.current;
    if (!current || !value || !dirty.current) return Promise.resolve(true);
    setStatus('saving');
    setError('');
    const work = (async () => {
      try {
        const payload = await encryptPrivateNote(note.id, value, current.key, current.payload.salt);
        if (!active.current || session.current !== current) return false;
        const { data, error: saveError } = await supabase.rpc('save_encrypted_note', {
          p_note_id: note.id, p_payload: payload, p_expected_updated_at: current.updatedAt,
        });
        if (saveError) throw saveError;
        if (!active.current || session.current !== current) return false;
        session.current = { ...current, payload, updatedAt: data.updated_at };
        // The public context never receives the open title, body, or checklist.
        dirty.current = draft.current !== value;
        setStatus(dirty.current ? 'pending' : 'saved');
        pushSnapshot(value.title, value.content);
        return true;
      } catch {
        if (active.current) {
          setStatus('failed');
          setError('Could not save securely. Your edits are still here.');
        }
        return false;
      }
    })().finally(() => {
      operation.current = null;
    });
    operation.current = work;
    return work;
  }, [note.id, pushSnapshot]);

  const scheduleSave = useCallback(() => {
    clearTimeout(timer.current);
    const flush = async () => {
      if (await persist() && dirty.current && active.current && !terminal.current) {
        timer.current = setTimeout(flush, 650);
      }
    };
    timer.current = setTimeout(flush, 650);
  }, [persist]);

  const change = useCallback((patch: Partial<PrivateNote>) => {
    if (!draft.current || terminal.current) return;
    draft.current = { ...draft.current, ...patch };
    dirty.current = true;
    setArcDraft(draft.current);
    setStatus('pending');
    scheduleSave();
  }, [scheduleSave]);

  const applyHistory = useCallback((direction: 'undo' | 'redo') => {
    if (terminal.current || !draft.current || note.note_type === 'checklist') return;
    // Capture any typing that has not yet reached the encrypted autosave.
    if (direction === 'undo' && dirty.current) {
      pushSnapshot(draft.current.title, draft.current.content);
    }
    const snapshot = direction === 'undo' ? undo() : redo();
    if (!snapshot) return;
    change(snapshot);
    setSeed(draft.current);
    setEditorVersion(version => version + 1);
  }, [change, note.note_type, pushSnapshot, redo, undo]);

  useEffect(() => {
    if (!seed || note.note_type === 'checklist') return;
    const keydown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return;
      if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]') &&
        !event.target.closest('[aria-label="Note title"], [aria-label="Note content"]')) return;
      event.preventDefault();
      applyHistory(event.shiftKey ? 'redo' : 'undo');
    };
    document.addEventListener('keydown', keydown, true);
    return () => document.removeEventListener('keydown', keydown, true);
  }, [applyHistory, note.note_type, seed]);

  const finish = useCallback(async (action: Action, destination: AppNavigationPath = '/home') => {
    if (terminal.current || !session.current) return false;
    terminal.current = true;
    setBusy(true);
    clearTimeout(timer.current);
    try {
      while (dirty.current) {
        if (!await persist() || !active.current) return false;
      }
      if (!active.current) return false;
      if (action === 'save') return true;
      if (action === 'remove') {
        const current = session.current;
        const value = draft.current;
        if (!current || !value) return false;
        const { error: unlockError } = await supabase.rpc('remove_note_encryption', {
          p_note_id: note.id, p_expected_updated_at: current.updatedAt,
          p_title: value.title, p_content: value.content, p_items: value.items,
        });
        if (unlockError) throw unlockError;
      }
      clearSession();
      if (action === 'leave') navigate(destination);
      // Other views see only the locked record (or the explicitly unprotected version).
      await syncNotes();
      return true;
    } catch {
      if (active.current) setError('Could not update the PIN lock. Please try again.');
      return false;
    } finally {
      terminal.current = false;
      if (active.current) setBusy(false);
    }
  }, [clearSession, navigate, note.id, persist, syncNotes]);

  useEffect(() => {
    const hide = () => {
      if (document.hidden && session.current) void finish('lock');
    };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [finish]);

  const unlock = async () => {
    if (terminal.current) return;
    terminal.current = true;
    setBusy(true);
    setError('');
    try {
      const { data, error: readError } = await supabase.from('notes').select('encrypted_payload,updated_at').eq('id', note.id).single();
      if (readError) throw readError;
      const payload = data.encrypted_payload as unknown as EncryptedNote;
      const opened = await unlockPrivateNote(note.id, payload, pin);
      if (!active.current) return;
      const value = { ...opened.value, content: note.note_type === 'checklist'
        ? opened.value.content : sanitizePrivateNoteContent(opened.value.content) };
      session.current = { key: opened.key, payload, updatedAt: data.updated_at };
      draft.current = value;
      dirty.current = false;
      clearHistory(value.title, value.content);
      setSeed(value);
      setArcDraft(value);
      setPin('');
      setStatus('saved');
    } catch (reason) {
      if (active.current) setError(reason instanceof Error ? reason.message : 'Could not unlock note.');
    } finally {
      terminal.current = false;
      if (active.current) setBusy(false);
    }
  };

  const back = () => {
    if (seed) void finish('leave');
    else navigate('/home');
  };

  const deleteButton = <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
    <AlertDialogTrigger asChild><Button variant="ghost" size="sm" className={noteButtonClass + ' hidden text-destructive md:inline-flex'} disabled={busy} aria-label="Delete locked note"><Trash className="h-5 w-5" /></Button></AlertDialogTrigger>
    <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete locked note?</AlertDialogTitle><AlertDialogDescription>No PIN is needed. This permanently deletes the note and cannot be undone.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground" onClick={async () => {
      setBusy(true);
      terminal.current = true;
      clearTimeout(timer.current);
      try {
        if (operation.current) await operation.current;
        await deleteNote(note.id);
        clearSession();
        navigate('/home');
      } finally { terminal.current = false; if (active.current) setBusy(false); }
    }}>Delete Forever</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
  </AlertDialog>;

  const applyArcContent = (html: string) => {
    const value = draft.current;
    if (!value || terminal.current) return;
    // Capture unsaved typing as well so Undo can restore the exact pre-Arc text.
    pushSnapshot(value.title, value.content);
    change({ content: sanitizePrivateNoteContent(html) });
    setSeed(draft.current);
    setEditorVersion(version => version + 1);
  };

  const mobileActions: NoteMobileAction[] = [
    ...(seed ? [
      { label: 'Lock now', icon: Lock, onSelect: () => void finish('lock') },
      { label: 'Remove PIN lock…', icon: LockOpen, onSelect: () => setRemoveOpen(true) },
    ] : []),
    { label: 'Delete locked note', icon: Trash, onSelect: () => setDeleteOpen(true), destructive: true },
  ];

  const regularEditorNote = seed ? { ...note, title: seed.title, content: seed.content, featured_image: undefined } : null;

  return <div className="min-h-[100dvh] md:pl-20">
    <header data-note-header className={noteHeaderClass}>
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" className={noteButtonClass} disabled={busy} aria-label="Back to notes" onClick={back}><ChevronLeft className="h-5 w-5" /></Button>
        <div className="flex items-center gap-2">
          {!seed && <span className="flex items-center gap-2 text-sm text-foreground"><Lock className="h-4 w-4 text-lock-gold" />Encrypted note</span>}
          {seed && note.note_type !== 'checklist' && <>
            <Button variant="ghost" size="sm" className={noteButtonClass} aria-label="Undo" disabled={busy || (!canUndo && status === 'saved')} onClick={() => applyHistory('undo')}><Undo2 className="h-5 w-5" /></Button>
            <Button variant="ghost" size="sm" className={noteButtonClass} aria-label="Redo" disabled={busy || !canRedo} onClick={() => applyHistory('redo')}><Redo2 className="h-5 w-5" /></Button>
          </>}
          {seed && <DropdownMenu><DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className={noteButtonClass + ' hidden md:inline-flex'} aria-label="PIN lock options" disabled={busy}><Lock className="h-5 w-5 text-lock-gold" /></Button>
          </DropdownMenuTrigger><DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void finish('lock')}>Lock now</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setRemoveOpen(true)}>Remove PIN lock…</DropdownMenuItem>
          </DropdownMenuContent></DropdownMenu>}
          <NoteMobileActions actions={mobileActions} disabled={busy} />
          {deleteButton}
        </div>
      </div>
    </header>
    {!seed ? <section className="mx-auto max-w-sm px-5 py-12 space-y-4 text-center">
      <Lock className="h-10 w-10 mx-auto text-lock-gold" /><h1 className="text-xl font-semibold">This note is locked</h1>
      <p className="text-sm text-muted-foreground">Enter your PIN to decrypt it. Forgotten PIN? You can still delete it, but its contents cannot be recovered.</p>
      <PinDialpad value={pin} onChange={setPin} onConfirm={unlock} disabled={busy} confirmLabel="Unlock note" />
      {busy && <p role="status" className="text-sm text-muted-foreground">Decrypting…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section> : regularEditorNote && <>
      {error && <div className="mx-auto max-w-3xl px-4 pt-2 flex items-center gap-3">
        <p role="alert" className="text-sm text-destructive">{error}</p>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void finish('save')}>Retry save</Button>
      </div>}
      {note.note_type === 'checklist'
        ? <ChecklistEditor key={editorVersion} note={regularEditorNote} privateItems={seed.items} onPrivateChange={change} privateBusy={busy} />
        : <NoteEditor key={editorVersion} note={regularEditorNote} onPrivateChange={change} privateBusy={busy} aiEnabled={aiEnabled} />}
      <NoteMobileDock disabled={busy} onNavigate={path => void finish('leave', path)} />
      {aiEnabled && !busy && arcDraft && <ArcPanel
        ephemeral
        noteTitle={arcDraft.title}
        noteContent={arcDraft.content}
        notePlainText={note.note_type === 'checklist'
          ? arcDraft.items.map(item => `- [${item.completed ? 'x' : ' '}] ${item.content}`).join('\n')
          : undefined}
        onContentReplace={note.note_type === 'checklist' ? undefined : applyArcContent}
      />}
      <span className="sr-only" role="status">{status === 'saved' ? 'Saved encrypted' : status === 'saving' ? 'Saving encrypted' : ''}</span>
      <AlertDialog open={removeOpen} onOpenChange={setRemoveOpen}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove PIN lock?</AlertDialogTitle>
          <AlertDialogDescription>This removes the extra PIN protection and makes sharing and the regular media tools available again.</AlertDialogDescription>
        </AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => void finish('remove')}>Remove lock</AlertDialogAction>
        </AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </>}
  </div>;
}
