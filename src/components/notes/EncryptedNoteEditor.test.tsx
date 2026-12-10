import { webcrypto } from 'node:crypto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { Note } from '@/contexts/NoteContext';
import { type EncryptedNote, lockPrivateNote, unlockPrivateNote } from '@/lib/noteEncryption';
import { EncryptedNoteEditor } from './EncryptedNoteEditor';

const fakes = vi.hoisted(() => ({
  updateNote: vi.fn(), syncNotes: vi.fn(async () => {}),
  deleteNote: vi.fn(async () => {}), rpc: vi.fn(), select: vi.fn(),
}));

vi.mock('@/contexts/NoteContext', () => ({ useNotes: () => ({
  updateNote: fakes.updateNote, syncNotes: fakes.syncNotes, deleteNote: fakes.deleteNote,
}) }));
vi.mock('@/hooks/useTitleFont', () => ({ useTitleFont: () => 'sans', useBodyFont: () => 'sans' }));
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ isSubscribed: true }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc: fakes.rpc, from: (table: string) => {
    if (table !== 'notes') throw new Error('Unexpected plaintext table access: ' + table);
    return { select: () => ({ eq: () => ({ single: fakes.select }) }) };
  },
} }));

// Drive the same PIN callback through the gate without depending on dialpad animation.
vi.mock('./PinDialpad', () => ({ PinDialpad: ({ value, onChange, onConfirm }: {
  value: string; onChange: (value: string) => void; onConfirm: () => void;
}) => <><input aria-label="PIN" value={value} onChange={e => onChange(e.target.value)} />
  <button onClick={onConfirm}>Unlock note</button></> }));

const id = 'e6ae1701-55e2-4a5e-b0d4-637da811f721';
const pin = '123456';
let stored: EncryptedNote;
let revision: string;
function mount(kind: 'note' | 'checklist' = 'note') {
  const note = { id, title: 'Locked note', content: '', encrypted_payload: stored,
    note_type: kind, isOwnedByUser: true } as Note;
  return render(<MemoryRouter><EncryptedNoteEditor note={note} /></MemoryRouter>);
}
function open(code: string) {
  fireEvent.change(screen.getByLabelText('PIN'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock note' }));
}

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
beforeEach(async () => {
  vi.clearAllMocks();
  revision = 'before';
  stored = await lockPrivateNote(id, { title: 'Synthetic private draft', content: '<h1>Heading</h1><p><strong>Body</strong></p><img src="https://example.net/test.png">', items: [{ content: 'Sample item', completed: false }] }, pin);
  fakes.select.mockImplementation(async () => ({ data: { encrypted_payload: stored, updated_at: revision } }));
  fakes.rpc.mockImplementation(async (rpc: string, args: { p_payload: EncryptedNote; p_expected_updated_at: string }) => {
    expect(rpc).toBe('save_encrypted_note');
    expect(args.p_expected_updated_at).toBe(revision);
    expect(JSON.stringify(args)).not.toContain('New private title');
    stored = args.p_payload;
    revision = 'after';
    return { data: { updated_at: revision } };
  });
});

describe('the regular editor behind the PIN gate', () => {
  it('keeps content out of the document with a wrong PIN and opens the full normal rich editor with the right PIN', async () => {
    mount();
    expect(screen.queryByLabelText('Note content')).not.toBeInTheDocument();
    open('111111');
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect PIN');
    open(pin);
    const editor = await screen.findByLabelText('Note content');
    expect(editor).toHaveClass('note-editor');
    expect(editor.querySelector('h1')).toHaveTextContent('Heading');
    expect(editor.querySelector('strong')).toHaveTextContent('Body');
    expect(editor.querySelector('img')).toBeNull();
    expect(screen.queryByLabelText('Share note')).not.toBeInTheDocument();
    const title = screen.getByLabelText('Note title');
    fireEvent.change(title, { target: { value: 'New private title' } });
    editor.innerHTML = '<p>New private body</p>';
    fireEvent.input(editor);
    await waitFor(() => expect(fakes.rpc).toHaveBeenCalledTimes(1), { timeout: 2500 });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved encrypted'));
    expect((await unlockPrivateNote(id, stored, pin)).value).toMatchObject({
      title: 'New private title', content: '<p>New private body</p>',
    });
    expect(fakes.updateNote).not.toHaveBeenCalled();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(screen.queryByLabelText('Note content')).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('uses the regular checklist and encrypts item edits without writing checklist rows', async () => {
    mount('checklist');
    open(pin);
    const item = await screen.findByDisplayValue('Sample item');
    expect(screen.getByText('Add item')).toBeInTheDocument();
    fireEvent.change(item, { target: { value: 'Edited item' } });
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(fakes.rpc).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect((await unlockPrivateNote(id, stored, pin)).value.items).toEqual([{ content: 'Edited item', completed: true }]);
    expect(fakes.updateNote).not.toHaveBeenCalled();
  });

  it('keeps edits in place when encrypted save fails instead of leaving the page', async () => {
    fakes.rpc.mockResolvedValue({ error: new Error('Conflict') });
    mount();
    open(pin);
    const title = await screen.findByLabelText('Note title');
    fireEvent.change(title, { target: { value: 'New private title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back to notes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your edits are still here');
    expect(screen.getByLabelText('Note title')).toHaveValue('New private title');
    expect(fakes.updateNote).not.toHaveBeenCalled();
  });
});
