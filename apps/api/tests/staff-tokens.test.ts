import assert from 'node:assert/strict';
import { test } from 'node:test';
import { challenge, csrfToken, digest, isToken, newToken, sameSecret } from '../src/staff/tokens.ts';

test('tokens are 256-bit unpadded base64url values that never repeat', () => {
  const tokens = new Set(Array.from({ length: 200 }, () => newToken()));
  assert.equal(tokens.size, 200);
  for (const token of tokens) {
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(isToken(token), true);
  }
});

test('only well-formed tokens are accepted before any database lookup', () => {
  for (const value of [undefined, null, 42, '', 'short', `${newToken()}x`, newToken().slice(1), `${newToken().slice(1)}=`,
    `${newToken().slice(1)}!`, ` ${newToken().slice(1)}`, ['a'.repeat(43)]]) assert.equal(isToken(value), false, String(value));
});

test('the stored digest is a SHA-256 that differs from the token', () => {
  const token = newToken();
  assert.equal(digest(token).length, 32);
  assert.deepEqual(digest(token), digest(token));
  assert.notDeepEqual(digest(token), digest(newToken()));
  assert.notEqual(digest(token).toString('base64url'), token);
});

test('the PKCE challenge is the unpadded base64url SHA-256 of the verifier', () => {
  // RFC 7636, appendix B.
  assert.equal(challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  assert.match(challenge(newToken()), /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(challenge(newToken()), challenge(newToken()));
});

test('the CSRF token is bound to its session and reveals neither the cookie value nor its digest', () => {
  const token = newToken();
  const csrf = csrfToken(token);
  assert.equal(csrfToken(token), csrf);
  assert.notEqual(csrfToken(newToken()), csrf);
  assert.notEqual(csrf, token);
  assert.notEqual(csrf, digest(token).toString('base64url'));
  assert.match(csrf, /^[A-Za-z0-9_-]{43}$/);
});

test('secrets compare in constant time and reject anything that is not an exact string', () => {
  assert.equal(sameSecret('abc', 'abc'), true);
  for (const received of ['abd', 'abcd', 'ab', '', undefined, null, 123, ['abc']]) assert.equal(sameSecret('abc', received), false);
});
