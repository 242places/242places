import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveStaffAccess } from '../src/staff/access.ts';

const complete = {
  STAFF_OIDC_CLIENT_ID: 'synthetic-client.apps.example',
  STAFF_OIDC_CLIENT_SECRET: 'synthetic-secret-value',
  STAFF_PUBLIC_ORIGIN: 'https://places.example',
  EDITORIAL_DATABASE_URL: 'postgres://editor:synthetic-password@127.0.0.1:5432/places',
};

test('no staff variable keeps staff off', () => {
  assert.deepEqual(resolveStaffAccess({}), {});
  assert.deepEqual(resolveStaffAccess({ PORT: '3000', API_RATE_LIMIT_MAX: '60' }), {});
});

test('a complete configuration is resolved for the routes', () => {
  const access = resolveStaffAccess(complete);
  assert.equal(access.unavailable, undefined);
  assert.equal(access.config?.clientId, complete.STAFF_OIDC_CLIENT_ID);
  assert.equal(access.config?.origin, 'https://places.example');
});

test('a partial or invalid configuration disables staff instead of throwing or echoing secrets', () => {
  const { STAFF_OIDC_CLIENT_SECRET: _secret, ...partial } = complete;
  const cases = [
    partial,
    { ...complete, STAFF_PUBLIC_ORIGIN: 'http://places.example' },
    { ...complete, EDITORIAL_DATABASE_URL: 'mysql://editor:synthetic-password@host/db' },
    { ...complete, STAFF_SESSION_TTL_SECONDS: '10' },
  ];
  for (const env of cases) {
    const access = resolveStaffAccess(env);
    assert.equal(access.config, undefined);
    assert.ok(access.unavailable);
    assert.doesNotMatch(access.unavailable, /synthetic-secret-value|synthetic-password/);
  }
  assert.match(resolveStaffAccess(partial).unavailable ?? '', /STAFF_OIDC_CLIENT_SECRET/);
});
