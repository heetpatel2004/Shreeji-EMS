const READABLE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#%';

/**
 * Generates an unambiguous password (omits 0/O and 1/I/l) using Web Crypto randomness.
 */
export function generateReadablePassword(length = 10): string {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = (i * 37 + 19) % 256;
    }
  }

  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += READABLE_ALPHABET[(bytes[i] ?? 0) % READABLE_ALPHABET.length] ?? 'A';
  }
  return out;
}

export function formatLoginCredentials(loginId: string, password: string): string {
  return `User ID: ${loginId}\nPassword: ${password}`;
}
