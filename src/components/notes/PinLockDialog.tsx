import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { PinDialpad } from './PinDialpad';
import { Lock, Check, ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { useNotes, Note } from '@/contexts/NoteContext';
import { useAuth } from '@/contexts/AuthContext';
import { offlineStorage } from '@/lib/offlineStorage';
import { lockPrivateNote, validNotePin } from '@/lib/noteEncryption';

export function PinLockDialog({ note, open, onOpenChange }: { note: Note; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [pin, setPin] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { syncNotes } = useNotes();
  const { user } = useAuth();
  const lock = async () => {
    if (!validNotePin(pin) || pin !== confirmation) { setError('Use 6–12 digits and enter the same PIN twice.'); return; }
    setBusy(true); setError('');
    try {
      const { data: fresh, error: readError } = await supabase.from('notes').select('*').eq('id', note.id).single();
      if (readError || !fresh) throw readError || new Error('Note not found');
      if (fresh.encrypted_payload) throw new Error('This note is already locked.');
      const { data: items, error: itemError } = await supabase.from('checklist_items').select('content,completed').eq('note_id', note.id).order('position');
      if (itemError) throw itemError;
      const payload = await lockPrivateNote(note.id, { title: fresh.title, content: fresh.content || '', items: items || [] }, pin);
      const { error: saveError } = await supabase.rpc('save_encrypted_note', { p_note_id: note.id, p_payload: payload, p_expected_updated_at: fresh.updated_at });
      if (saveError) throw saveError;
      if (user) await offlineStorage.deleteNote(note.id, user.id);
      setPin(''); setConfirmation('');
      setStep(3);
    } catch (e) { setError(e instanceof Error ? e.message : (e as { message?: string })?.message || 'Could not lock the note.'); }
    finally { setBusy(false); }
  };
  const reset = (next: boolean) => { if (!busy) { if (step === 3) syncNotes(); setPin(''); setConfirmation(''); setError(''); setStep(1); onOpenChange(next); } };
  return <Dialog open={open} onOpenChange={reset}>
    <DialogContent className="pin-lock-screen" onClick={e => e.stopPropagation()}>
      <div className="mx-auto w-full max-w-sm flex flex-col items-center gap-4 py-6">
        <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center text-lock-gold">{step === 3 ? <Check className="h-9 w-9" /> : <Lock className="h-7 w-7" />}</div>
        <DialogHeader className="text-center sm:text-center">
          <p className="text-xs uppercase tracking-widest text-muted-foreground">{step === 3 ? 'Protected' : `Step ${step} of 2`}</p>
          <DialogTitle className="text-2xl">{step === 1 ? 'Choose your PIN' : step === 2 ? 'Confirm your PIN' : 'Your note is locked'}</DialogTitle>
          <DialogDescription>{step === 1 ? 'Pick a unique PIN. Your note will be encrypted.' : step === 2 ? 'Enter the same PIN again to lock your note.' : 'Only your PIN can open it. You can still delete it without the PIN.'}</DialogDescription>
        </DialogHeader>
        {step !== 3 && <PinDialpad value={step === 1 ? pin : confirmation} disabled={busy} onChange={v => { setError(''); step === 1 ? setPin(v) : setConfirmation(v); }} onConfirm={() => { if (step === 1) setStep(2); else lock(); }} confirmLabel={step === 1 ? 'Continue to confirm PIN' : 'Confirm and lock note'} />}
        {error && <p role="alert" className="text-sm text-destructive text-center">{error}</p>}
        {busy && <p role="status" className="text-sm text-muted-foreground">Encrypting your note…</p>}
        {step === 1 && <p className="text-xs text-muted-foreground text-center max-w-xs">Forgotten PINs cannot be recovered. Remove images and shares first. Locking removes this note's saved Arc history.</p>}
        {step === 2 && !busy && <Button variant="ghost" onClick={() => { setStep(1); setConfirmation(''); setError(''); }}><ChevronLeft className="h-4 w-4 mr-1" />Change PIN</Button>}
        {step === 3 && <Button size="lg" className="w-full max-w-[280px] rounded-2xl h-14" onClick={() => reset(false)}><Check className="h-6 w-6 mr-2" />Done</Button>}
      </div>
    </DialogContent>
  </Dialog>;
}
