export type EncryptedNote = { v: 1; salt: string; iv: string; ciphertext: string };
export type PrivateNote = { title: string; content: string; items: { content: string; completed: boolean }[] };
const ITERATIONS = 600000;
const encode = (bytes: Uint8Array) => btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));
const decode = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
export const validNotePin = (pin: string) => /^\d{6,12}$/.test(pin);
async function derive(pin: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new Uint8Array(salt), iterations: ITERATIONS, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptPrivateNote(noteId: string, value: PrivateNote, key: CryptoKey, salt: string): Promise<EncryptedNote> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(noteId) }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { v: 1, salt, iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext)) };
}
export async function lockPrivateNote(noteId: string, value: PrivateNote, pin: string) {
  if (!validNotePin(pin)) throw new Error('Use a PIN with 6–12 digits.');
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = encode(saltBytes);
  const key = await derive(pin, saltBytes);
  return encryptPrivateNote(noteId, value, key, salt);
}
export async function unlockPrivateNote(noteId: string, payload: EncryptedNote, pin: string) {
  if (payload.v !== 1 || !validNotePin(pin)) throw new Error('Incorrect PIN.');
  try {
    const key = await derive(pin, decode(payload.salt));
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(payload.iv), additionalData: new TextEncoder().encode(noteId) }, key, decode(payload.ciphertext));
    const value = JSON.parse(new TextDecoder().decode(plaintext)) as PrivateNote;
    if (typeof value.title !== 'string' || typeof value.content !== 'string' || !Array.isArray(value.items)) throw new Error();
    return { key, value };
  } catch { throw new Error('Incorrect PIN, or this note could not be decrypted.'); }
}
