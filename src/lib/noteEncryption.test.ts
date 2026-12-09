// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { lockPrivateNote, unlockPrivateNote, encryptPrivateNote, validNotePin } from './noteEncryption';
const value = { title: 'Private trip', content: '<p>Secret plans</p>', items: [{ content: 'Passport', completed: true }] };
describe('encrypted PIN notes', () => {
  it('encrypts title, text and checklist items and restores them only with the right PIN', async () => {
    const payload = await lockPrivateNote('note-a', value, '928471');
    expect(JSON.stringify(payload)).not.toContain('Secret plans');
    expect(JSON.stringify(payload)).not.toContain('Passport');
    const unlocked = await unlockPrivateNote('note-a', payload, '928471');
    expect(unlocked.value).toEqual(value);
    await expect(unlockPrivateNote('note-a', payload, '111111')).rejects.toThrow();
    await expect(unlockPrivateNote('note-b', payload, '928471')).rejects.toThrow();
    const saved = await encryptPrivateNote('note-a', { ...value, title: 'Updated' }, unlocked.key, payload.salt);
    expect(saved.iv).not.toBe(payload.iv);
    expect((await unlockPrivateNote('note-a', saved, '928471')).value.title).toBe('Updated');
  });
  it('rejects short or nonnumeric PINs', async () => {
    expect(validNotePin('1234')).toBe(false);
    expect(validNotePin('abcdef')).toBe(false);
    expect(validNotePin('123456')).toBe(true);
    await expect(lockPrivateNote('a', value, '1234')).rejects.toThrow();
  });
});
