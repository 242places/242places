import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCookie, serializeCookie } from '../src/staff/cookies.ts';

test('a cookie is read by exact name, ignoring prefixes and surrounding spaces', () => {
  const header = 'other=1; 242staff_session=abc ; x242staff_session=wrong; empty=';
  assert.equal(readCookie(header, '242staff_session'), 'abc');
  assert.equal(readCookie(header, 'other'), '1');
  assert.equal(readCookie(header, 'empty'), '');
  assert.equal(readCookie(header, 'missing'), undefined);
  assert.equal(readCookie(undefined, '242staff_session'), undefined);
  assert.equal(readCookie('malformed; =value; name', 'name'), undefined);
});

test('a cookie carries a path, a bounded lifetime and secure attributes', () => {
  assert.equal(serializeCookie('a', 'b'),
    'a=b; Path=/; HttpOnly; SameSite=Lax');
  assert.equal(serializeCookie('a', 'b', { path: '/staff/auth', maxAge: 600, secure: true, sameSite: 'Strict' }),
    'a=b; Path=/staff/auth; Max-Age=600; HttpOnly; Secure; SameSite=Strict');
  assert.equal(serializeCookie('a', '', { maxAge: 0 }).includes('Max-Age=0'), true);
  assert.equal(serializeCookie('a', '', { maxAge: -5 }).includes('Max-Age=0'), true);
  assert.equal(serializeCookie('a', 'b', { maxAge: 1.9 }).includes('Max-Age=1'), true);
  assert.equal(serializeCookie('a', 'b', { httpOnly: false }).includes('HttpOnly'), false);
});

test('cookie names and values are restricted to opaque token characters', () => {
  for (const [name, value] of [['a b', 'c'], ['a', 'b c'], ['a=b', 'c'], ['a', 'b;c'], ['a', 'é']] as const) {
    assert.throws(() => serializeCookie(name, value), /Invalid cookie/);
  }
});
