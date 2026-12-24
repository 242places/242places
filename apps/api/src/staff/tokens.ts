import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A 256-bit opaque value from the system CSPRNG, base64url encoded: 43 characters, no padding. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function isToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN.test(value);
}

/** Only this digest is stored. A copy of the database cannot be replayed as a cookie. */
export function digest(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/** The PKCE S256 challenge of a code verifier: base64url(SHA-256(verifier)), without padding. */
export function challenge(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

/** The CSRF token of a session: a keyed digest of the cookie value, which script cannot read (HttpOnly). */
export function csrfToken(sessionToken: string): string {
  return createHmac('sha256', sessionToken).update('242places staff csrf v1').digest('base64url');
}

export function sameSecret(expected: string, received: unknown): boolean {
  if (typeof received !== 'string') return false;
  const left = createHash('sha256').update(expected).digest();
  const right = createHash('sha256').update(received).digest();
  return timingSafeEqual(left, right);
}
