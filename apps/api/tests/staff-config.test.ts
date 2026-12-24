import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readStaffAccessConfig } from '../src/staff/config.ts';

const complete = {
  STAFF_OIDC_CLIENT_ID: 'synthetic-client.apps.example',
  STAFF_OIDC_CLIENT_SECRET: 'synthetic-secret-value',
  STAFF_PUBLIC_ORIGIN: 'https://places.example',
  EDITORIAL_DATABASE_URL: 'postgres://editor:synthetic-password@127.0.0.1:5432/places',
};

test('staff access stays off when no staff variable is set', () => {
  assert.equal(readStaffAccessConfig({}), undefined);
  assert.equal(readStaffAccessConfig({ PORT: '3000', API_RATE_LIMIT_MAX: '60' }), undefined);
  assert.equal(readStaffAccessConfig({ STAFF_OIDC_CLIENT_ID: '', STAFF_PUBLIC_ORIGIN: '  ' }), undefined);
});

test('a complete configuration uses Google, Secure cookies and an eight hour session by default', () => {
  const config = readStaffAccessConfig(complete)!;
  assert.equal(config.issuer.href, 'https://accounts.google.com/');
  assert.equal(config.origin, 'https://places.example');
  assert.equal(config.redirectUri, 'https://places.example/staff/auth/callback');
  assert.equal(config.sessionTtlSeconds, 8 * 60 * 60);
  assert.equal(config.secureCookies, true);
  assert.equal(config.clientId, complete.STAFF_OIDC_CLIENT_ID);
});

test('a partial configuration fails fast and names the missing variables without echoing values', () => {
  const { EDITORIAL_DATABASE_URL: _database, STAFF_OIDC_CLIENT_SECRET: _secret, ...partial } = complete;
  assert.throws(() => readStaffAccessConfig(partial), error => {
    assert.match((error as Error).message, /EDITORIAL_DATABASE_URL, STAFF_OIDC_CLIENT_SECRET/);
    assert.doesNotMatch((error as Error).message, /synthetic/);
    return true;
  });
  assert.throws(() => readStaffAccessConfig({ STAFF_SESSION_TTL_SECONDS: '600' }), /STAFF_OIDC_CLIENT_ID/);
});

test('the public origin must be an HTTPS origin, or plain HTTP on loopback for local development', () => {
  const local = readStaffAccessConfig({ ...complete, STAFF_PUBLIC_ORIGIN: 'http://localhost:3000/' })!;
  assert.equal(local.origin, 'http://localhost:3000');
  assert.equal(local.secureCookies, false);
  for (const origin of ['http://places.example', 'https://places.example/app', 'https://places.example?x=1',
    'https://user:pass@places.example', 'ftp://places.example', 'places.example', 'https://places.example#top']) {
    assert.throws(() => readStaffAccessConfig({ ...complete, STAFF_PUBLIC_ORIGIN: origin }), /Invalid STAFF_PUBLIC_ORIGIN/, origin);
  }
});

test('the issuer follows the same transport rule and rejects embedded credentials', () => {
  const local = readStaffAccessConfig({ ...complete, STAFF_OIDC_ISSUER: 'http://127.0.0.1:9000' })!;
  assert.equal(local.issuer.origin, 'http://127.0.0.1:9000');
  assert.equal(local.allowInsecureIssuer, true);
  assert.equal(readStaffAccessConfig(complete)!.allowInsecureIssuer, false);
  for (const issuer of ['http://issuer.example', 'https://u:p@issuer.example', 'https://issuer.example/?x=1', 'not a url']) {
    assert.throws(() => readStaffAccessConfig({ ...complete, STAFF_OIDC_ISSUER: issuer }), /Invalid STAFF_OIDC_ISSUER/, issuer);
  }
});

test('the database URL must be PostgreSQL and is never included in the error', () => {
  for (const value of ['mysql://editor:synthetic-password@host/db', 'synthetic-password', 'postgres://']) {
    assert.throws(() => readStaffAccessConfig({ ...complete, EDITORIAL_DATABASE_URL: value }), error => {
      assert.match((error as Error).message, /Invalid EDITORIAL_DATABASE_URL/);
      assert.doesNotMatch((error as Error).message, /synthetic-password/);
      return true;
    }, value);
  }
});

test('the session lifetime is bounded between five minutes and one day', () => {
  assert.equal(readStaffAccessConfig({ ...complete, STAFF_SESSION_TTL_SECONDS: '300' })!.sessionTtlSeconds, 300);
  assert.equal(readStaffAccessConfig({ ...complete, STAFF_SESSION_TTL_SECONDS: '86400' })!.sessionTtlSeconds, 86_400);
  for (const value of ['299', '86401', '0', '-5', '1.5', 'abc', '1e3']) {
    assert.throws(() => readStaffAccessConfig({ ...complete, STAFF_SESSION_TTL_SECONDS: value }), /Invalid STAFF_SESSION_TTL_SECONDS/, value);
  }
});

test('an optional Workspace domain is normalized and validated', () => {
  assert.equal(readStaffAccessConfig(complete)!.allowedDomain, undefined);
  assert.equal(readStaffAccessConfig({ ...complete, STAFF_OIDC_ALLOWED_DOMAIN: ' Example.COM ' })!.allowedDomain, 'example.com');
  for (const value of ['example', 'https://example.com', 'a b.com', '-bad.example', 'example..com', 'example.com/path']) {
    assert.throws(() => readStaffAccessConfig({ ...complete, STAFF_OIDC_ALLOWED_DOMAIN: value }), /Invalid STAFF_OIDC_ALLOWED_DOMAIN/, value);
  }
});
