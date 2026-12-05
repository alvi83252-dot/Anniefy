/**
 * Device accounts. Passwords are never stored: each one is hashed with
 * PBKDF2-SHA256 (150k iterations, random 128-bit salt) through the Web Crypto
 * API. This is the local-first mode; docs/SUPABASE.md explains how to move
 * accounts and libraries to Supabase for multi-device sync.
 */

const ITERATIONS = 150_000;
const KEY_BITS = 256;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function randomId(prefix = ''): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function derive(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    KEY_BITS,
  );
  return toBase64(new Uint8Array(bits));
}

export async function hashPassword(password: string): Promise<{ hash: string; salt: string }> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const hash = await derive(password, salt);
  return { hash, salt: toBase64(salt) };
}

export async function verifyPassword(password: string, hash: string, salt: string): Promise<boolean> {
  try {
    const derived = await derive(password, fromBase64(salt));
    // Constant-time-ish comparison.
    if (derived.length !== hash.length) return false;
    let diff = 0;
    for (let i = 0; i < derived.length; i += 1) diff |= derived.charCodeAt(i) ^ hash.charCodeAt(i);
    return diff === 0;
  } catch {
    return false;
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateSignup(email: string, password: string, name: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(email))) return 'Enter a valid email address.';
  if (name.trim().length < 2) return 'Choose a listener name with at least 2 characters.';
  if (password.length < 8) return 'Use a password with at least 8 characters.';
  if (!/[a-z]/i.test(password) || !/[0-9]/.test(password)) return 'Mix letters and numbers in your password.';
  return null;
}
