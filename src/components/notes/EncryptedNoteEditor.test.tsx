import { webcrypto } from 'node:crypto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Note } from '@/contexts/NoteContext';
import { type EncryptedNote, lockPrivateNote, unlockPrivateNote } from '@/lib/noteEncryption';
import { EncryptedNoteEditor } from './EncryptedNoteEditor';

const fakes = vi.hoisted(() => ({
  updateNote: vi.fn(), syncNotes: vi.fn(async () => {}),
  deleteNote: vi.fn(async () => {}), rpc: vi.fn(), select: vi.fn(), request: vi.fn(),
}));

vi.mock('@/contexts/NoteContext', () => ({ useNotes: () => ({
  updateNote: fakes.updateNote, syncNotes: fakes.syncNotes, deleteNote: fakes.deleteNote,
}) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'synthetic-user' } }) }));
vi.mock('@/hooks/useTitleFont', () => ({ useTitleFont: () => 'sans', useBodyFont: () => 'sans' }));
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ isSubscribed: true }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: { getSession: async () => ({ data: { session: { access_token: 'test-only-token' } } }) },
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
function RouteProbe() { return <span data-testid="route">{useLocation().pathname}</span>; }
function mount(kind: 'note' | 'checklist' = 'note', aiEnabled = true) {
  const note = { id, title: 'Locked note', content: '', encrypted_payload: stored,
    note_type: kind, isOwnedByUser: true } as Note;
  return render(<MemoryRouter initialEntries={[`/note/${id}`]}><EncryptedNoteEditor note={note} aiEnabled={aiEnabled} /><RouteProbe /></MemoryRouter>);
}
function open(code: string) {
  fireEvent.change(screen.getByLabelText('PIN'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock note' }));
}

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  Element.prototype.scrollIntoView = vi.fn();
  document.queryCommandState = () => false;
  Range.prototype.getClientRects = () => [new DOMRect(0, 20, 40, 20)] as unknown as DOMRectList;
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
beforeEach(async () => {
  vi.clearAllMocks();
  fakes.request.mockReset();
  vi.stubGlobal('fetch', fakes.request);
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

afterEach(() => vi.restoreAllMocks());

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

  it('only sends text on request and applies Arc’s reply through the encrypted save path', async () => {
    fakes.request.mockResolvedValue(new Response(JSON.stringify({
      content: '<p>Revised synthetic content</p> ![no](https://example.net/reply.png)',
    }), { headers: { 'Content-Type': 'application/json' } }));
    mount();
    expect(screen.queryByRole('button', { name: 'Chat with Archie' })).not.toBeInTheDocument();
    open(pin);
    const editor = await screen.findByLabelText('Note content');
    editor.innerHTML = '<p>Uncommitted draft text</p>';
    fireEvent.input(editor);
    const launcher = screen.getByRole('button', { name: 'Chat with Archie' });
    expect(launcher.querySelector('.lucide-face-slightly-smiling')).toBeInTheDocument();
    expect(launcher.querySelector('img')).not.toBeInTheDocument();
    fireEvent.click(launcher);
    expect(screen.queryByTitle('Chat history')).not.toBeInTheDocument();
    expect(fakes.request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Improve Writing' }));
    const apply = await screen.findByRole('button', { name: 'Apply to Note' });
    expect(fakes.request).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fakes.request.mock.calls[0][1].body);
    expect(body.messages[0].content).toContain('Uncommitted draft text');
    expect(JSON.stringify(body)).not.toContain('updated_at');
    expect(JSON.stringify(body)).not.toContain(pin);
    expect(document.querySelector('img[src*="reply.png"]')).not.toBeInTheDocument();
    expect(editor).toHaveTextContent('Uncommitted draft text');
    fireEvent.click(apply);
    expect(screen.getByLabelText('Note content')).toHaveTextContent('Revised synthetic content');
    await waitFor(() => expect(fakes.rpc).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect(JSON.stringify(fakes.rpc.mock.calls)).not.toContain('Revised synthetic content');
    expect((await unlockPrivateNote(id, stored, pin)).value.content).toContain('Revised synthetic content');
    expect(fakes.updateNote).not.toHaveBeenCalled();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(screen.queryByText('Revised synthetic content', { exact: false })).not.toBeInTheDocument();
    open(pin);
    fireEvent.click(await screen.findByRole('button', { name: 'Chat with Archie' }));
    expect(screen.queryByRole('button', { name: 'Apply to Note' })).not.toBeInTheDocument();
  });

  it('sends only selected text from the inline editor and saves the replacement encrypted', async () => {
    fakes.request.mockResolvedValue(new Response(JSON.stringify({
      content: '<strong>New body</strong><img src="https://example.net/reply.png">',
    })));
    mount();
    open(pin);
    const editor = await screen.findByLabelText('Note content');
    const range = document.createRange();
    range.selectNodeContents(editor.querySelector('strong')!);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent(document, new Event('selectionchange'));
    const inlineButton = await screen.findByRole('button', { name: 'Edit with Archie' });
    expect(inlineButton.querySelector('.lucide-face-slightly-smiling-plus')).toBeInTheDocument();
    fireEvent.mouseDown(inlineButton);
    expect(fakes.request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Improve$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Replace' }));
    const { inlineEdit } = JSON.parse(fakes.request.mock.calls[0][1].body);
    expect(inlineEdit).toEqual({ instruction: 'improve', selectedText: 'Body', noteTitle: '', noteContext: '' });
    expect(editor).toHaveTextContent('Heading');
    expect(editor).toHaveTextContent('New body');
    expect(editor.querySelector('img')).toBeNull();
    await waitFor(() => expect(fakes.rpc).toHaveBeenCalledTimes(1), { timeout: 2500 });
    expect((await unlockPrivateNote(id, stored, pin)).value.content).toContain('New body');
    expect(fakes.updateNote).not.toHaveBeenCalled();
  });

  it('aborts an in-flight Arc request when the note relocks', async () => {
    let signal: AbortSignal | undefined;
    fakes.request.mockImplementation((_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    mount();
    open(pin);
    fireEvent.click(await screen.findByRole('button', { name: 'Chat with Archie' }));
    fireEvent.click(screen.getByRole('button', { name: 'Improve Writing' }));
    await waitFor(() => expect(signal?.aborted).toBe(false));
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(signal?.aborted).toBe(true);
    expect(screen.queryByPlaceholderText('Message Archie...')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chat with Archie' })).not.toBeInTheDocument();
  });

  it('introduces Archie with the grinning icon without sending the locked note', async () => {
    mount();
    open(pin);
    fireEvent.click(await screen.findByRole('button', { name: 'Chat with Archie' }));
    expect(screen.getByText('AI Helper of Arc Notes')).toBeInTheDocument();
    expect(document.querySelectorAll('.lucide-face-grinning')).toHaveLength(2);
    expect(document.querySelector('img[alt="Arc AI"]')).not.toBeInTheDocument();
    const box = screen.getByPlaceholderText('Message Archie...');
    fireEvent.change(box, { target: { value: 'What is your name?' } });
    fireEvent.submit(box.closest('form')!);
    expect(await screen.findByText('I’m Archie, the AI Helper of Arc Notes.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply to Note' })).not.toBeInTheDocument();
    expect(fakes.request).not.toHaveBeenCalled();
    expect(fakes.rpc).not.toHaveBeenCalled();
  });

  it('honors the AI preference after unlock', async () => {
    mount('note', false);
    open(pin);
    await screen.findByLabelText('Note content');
    expect(screen.queryByRole('button', { name: 'Chat with Archie' })).not.toBeInTheDocument();
  });

  it('can discuss unlocked checklist rows without replacing them', async () => {
    fakes.request.mockResolvedValue(new Response(JSON.stringify({ content: 'Try sorting by urgency.' })));
    mount('checklist');
    open(pin);
    fireEvent.click(await screen.findByRole('button', { name: 'Chat with Archie' }));
    const box = screen.getByPlaceholderText('Message Archie...');
    fireEvent.change(box, { target: { value: 'What is on the list?' } });
    fireEvent.submit(box.closest('form')!);
    await waitFor(() => expect(screen.getByText('Try sorting by urgency.')).toBeInTheDocument());
    expect(JSON.parse(fakes.request.mock.calls[0][1].body).messages[0].content).toContain('- [ ] Sample item');
    expect(screen.queryByRole('button', { name: /apply to note|create note/i })).not.toBeInTheDocument();
    expect(fakes.rpc).not.toHaveBeenCalled();
  });

  it('opens mobile navigation without editing, then saves encrypted before switching pages', async () => {
    mount('note', false);
    expect(screen.queryByRole('button', { name: 'Open note navigation' })).not.toBeInTheDocument();
    open(pin);
    const title = await screen.findByLabelText('Note title');
    fireEvent.change(title, { target: { value: 'New private title' } });
    const trigger = screen.getByRole('button', { name: 'Open note navigation' });
    fireEvent.click(trigger);
    expect(screen.getByRole('navigation', { name: 'Note navigation' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Note navigation' })).not.toBeInTheDocument();
    const close = screen.getByRole('button', { name: 'Close note navigation' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: 'Escape' });
    expect(screen.queryByRole('navigation', { name: 'Note navigation' })).not.toBeInTheDocument();
    const reopened = screen.getByRole('button', { name: 'Open note navigation' });
    expect(reopened).toHaveFocus();
    fireEvent.click(reopened);
    expect(screen.getByTestId('route')).toHaveTextContent('/note/');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await waitFor(() => expect(screen.getByTestId('route')).toHaveTextContent('/settings'));
    expect(fakes.rpc).toHaveBeenCalledTimes(1);
    expect(fakes.updateNote).not.toHaveBeenCalled();
    expect((await unlockPrivateNote(id, stored, pin)).value.title).toBe('New private title');
    expect(screen.queryByLabelText('Note content')).not.toBeInTheDocument();
  });

  it('keeps back and history controls visible and requires confirmation from the actions menu', async () => {
    mount();
    open(pin);
    await screen.findByLabelText('Note content');
    expect(screen.getByRole('button', { name: 'Back to notes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Redo' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Note actions' }), { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: 'Lock now' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /share|export|cover/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete locked note' }));
    expect(await screen.findByRole('alertdialog', { name: 'Delete locked note?' })).toBeInTheDocument();
    expect(fakes.deleteNote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Note content')).toBeInTheDocument();
  });

  it('does not navigate from the mobile dock if the encrypted save fails', async () => {
    fakes.rpc.mockResolvedValue({ error: new Error('Conflict') });
    mount();
    open(pin);
    const title = await screen.findByLabelText('Note title');
    fireEvent.change(title, { target: { value: 'New private title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open note navigation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ideas' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your edits are still here');
    expect(screen.getByTestId('route')).toHaveTextContent('/note/');
    expect(screen.getByLabelText('Note title')).toHaveValue('New private title');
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
