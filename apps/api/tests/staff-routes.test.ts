import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { postgresContributions } from '../src/contributions/store.ts';
import { postgresModeration } from '../src/contributions/moderation-store.ts';
import type { PGlite } from '@electric-sql/pglite';
import { loadCatalog } from '242places';
import type { GeographicCatalog } from '242places';
import { buildApp } from '../src/app.ts';
import { readStaffAccessConfig } from '../src/staff/config.ts';
import { OidcClient, type FetchLike } from '../src/staff/oidc.ts';
import type { StaffRouteOptions } from '../src/staff/routes.ts';
import { PgStaffStore } from '../src/staff/store.ts';
import { digest, newToken } from '../src/staff/tokens.ts';
import { asAdministrator, asRole, createEditorialDatabase, createStoreDatabase } from './support/database.ts';

const issuer = 'https://issuer.example';
const issuerParameter = `iss=${encodeURIComponent(issuer)}`;
const clientId = 'synthetic-client';
const clientSecret = 'synthetic-secret-value';
const kid = 'route-key';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
const catalog = await loadCatalog();
const target = catalog.resources.communes[0]!;

let currentNonce = '';
let identity = { email: 'reviewer@example.test', subject: 'subject-one', verified: true };

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function idToken(): string {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'RS256', kid, typ: 'JWT' });
  const payload = encode({
    iss: issuer, aud: clientId, sub: identity.subject, email: identity.email,
    email_verified: identity.verified, nonce: currentNonce, iat: now, exp: now + 300,
  });
  return `${header}.${payload}.${sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url')}`;
}

const oidcFetch: FetchLike = async input => {
  const url = String(input);
  if (url.endsWith('/.well-known/openid-configuration')) {
    return Response.json({ issuer, authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`,
      response_types_supported: ['code'], subject_types_supported: ['public'],
      authorization_response_iss_parameter_supported: true,
      id_token_signing_alg_values_supported: ['RS256'], token_endpoint_auth_methods_supported: ['client_secret_post'] });
  }
  if (url.endsWith('/jwks')) return Response.json({ keys: [{ ...jwk, kid, kty: 'RSA', use: 'sig' }] });
  if (url.endsWith('/token')) {
    return Response.json({ access_token: 'synthetic-access-token', token_type: 'Bearer', expires_in: 3600, id_token: idToken() });
  }
  return new Response('not found', { status: 404 });
};

async function setup(
  t: { after(fn: () => unknown): void },
  origin = 'http://localhost:3000',
  extras: Partial<StaffRouteOptions> = {},
) {
  const db = await createStoreDatabase();
  t.after(() => db.close());
  const store = new PgStaffStore(db);
  const config = readStaffAccessConfig({
    STAFF_OIDC_CLIENT_ID: clientId,
    STAFF_OIDC_CLIENT_SECRET: clientSecret,
    STAFF_PUBLIC_ORIGIN: origin,
    STAFF_OIDC_ISSUER: issuer,
    EDITORIAL_DATABASE_URL: 'postgres://editor:synthetic-password@127.0.0.1:5432/places',
  })!;
  const app = await buildApp({ staff: { config, store, oidc: new OidcClient(config, oidcFetch), ...extras } });
  t.after(() => app.close());
  return { db, store, config, app };
}

async function addMember(db: PGlite, email: string, roles: string[]): Promise<string> {
  return asAdministrator(db, async () => (await db.query<{ id: string }>(
    'INSERT INTO editorial.staff_member (email, roles) VALUES ($1, $2::text[]) RETURNING id', [email, roles])).rows[0]!.id);
}

async function signIn(store: PgStaffStore, db: PGlite, email: string, roles: string[], ttl = 3600) {
  const memberId = await addMember(db, email, roles);
  const token = newToken();
  await store.openSession(memberId, digest(token), ttl);
  return { memberId, token, cookie: `242staff_session=${token}` };
}

function setCookies(headers: Record<string, unknown>): string[] {
  const value = headers['set-cookie'];
  return Array.isArray(value) ? value.map(String) : typeof value === 'string' ? [value] : [];
}

function cookie(headers: Record<string, unknown>, name: string): string | undefined {
  for (const value of setCookies(headers)) {
    const match = value.match(new RegExp(`^${name}=([^;]*)`));
    if (match) return match[1];
  }
  return undefined;
}

async function csrf(app: Awaited<ReturnType<typeof buildApp>>, cookieHeader: string): Promise<string> {
  const response = await app.inject({ url: '/staff/session', headers: { cookie: cookieHeader } });
  assert.equal(response.statusCode, 200);
  return response.json().csrfToken;
}

test('a sign-in attempt sets the binding cookie and redirects with PKCE, state and nonce', async t => {
  const { app, db } = await setup(t);
  const response = await app.inject('/staff/auth/start');
  assert.equal(response.statusCode, 302);
  assert.equal(response.headers['cache-control'], 'no-store');
  const location = new URL(String(response.headers.location));
  assert.equal(location.origin + location.pathname, `${issuer}/authorize`);
  assert.equal(location.searchParams.get('client_id'), clientId);
  assert.equal(location.searchParams.get('redirect_uri'), 'http://localhost:3000/staff/auth/callback');
  assert.equal(location.searchParams.get('code_challenge_method'), 'S256');
  assert.match(location.searchParams.get('code_challenge') ?? '', /^[A-Za-z0-9_-]{43}$/);
  const binding = cookie(response.headers, '242staff_binding');
  assert.ok(binding);
  const header = setCookies(response.headers).find(value => value.startsWith('242staff_binding='));
  assert.match(header ?? '', /Path=\/staff\/auth; Max-Age=600; HttpOnly; SameSite=Lax/);
  const attempt = (await db.query<{ binding: string }>(
    "SELECT encode(binding_hash, 'hex') AS binding FROM editorial.staff_login_attempt")).rows[0]!;
  assert.equal(attempt.binding, digest(binding).toString('hex'));
});

async function prepareCallback(store: PgStaffStore) {
  const state = newToken();
  const binding = newToken();
  const nonce = newToken();
  await store.startSignIn({ stateHash: digest(state), bindingHash: digest(binding), nonce, codeVerifier: newToken() }, 600);
  currentNonce = nonce;
  return { state, binding };
}

test('a callback consumes its attempt once, pins the subject and opens a session', async t => {
  const { app, db, store } = await setup(t);
  await addMember(db, 'reviewer@example.test', ['reviewer']);
  identity = { email: 'Reviewer@Example.test', subject: 'subject-one', verified: true };
  const { state, binding } = await prepareCallback(store);
  const callback = `/staff/auth/callback?code=code-value&state=${state}&${issuerParameter}`;
  const response = await app.inject({ url: callback,
    headers: { cookie: `242staff_binding=${binding}` } });
  assert.equal(response.statusCode, 303);
  assert.equal(response.headers.location, 'http://localhost:3000/');
  assert.equal(response.headers['cache-control'], 'no-store');
  const token = cookie(response.headers, '242staff_session');
  assert.ok(token);
  const sessionHeader = setCookies(response.headers).find(value => value.startsWith('242staff_session='));
  assert.match(sessionHeader ?? '', /Path=\/; Max-Age=28800; HttpOnly; SameSite=Lax/);
  assert.equal(cookie(response.headers, '242staff_binding'), '');
  const session = await store.findSession(digest(token));
  assert.equal(session?.email, 'reviewer@example.test');
  assert.equal((await store.findMemberByEmail('reviewer@example.test'))?.oidcSubject, 'subject-one');
  const replay = await app.inject({ url: callback,
    headers: { cookie: `242staff_binding=${binding}` } });
  assert.equal(replay.statusCode, 400);
});

test('a callback refuses a wrong binding, an unknown account, a foreign subject and a failed provider', async t => {
  const { app, db, store } = await setup(t);
  await addMember(db, 'reviewer@example.test', ['reviewer']);
  identity = { email: 'reviewer@example.test', subject: 'subject-one', verified: true };

  const first = await prepareCallback(store);
  const wrongBinding = await app.inject({ url: `/staff/auth/callback?code=code&state=${first.state}`,
    headers: { cookie: `242staff_binding=${newToken()}` } });
  assert.equal(wrongBinding.statusCode, 400);

  const unknown = await prepareCallback(store);
  identity = { email: 'stranger@example.test', subject: 'subject-two', verified: true };
  const forbidden = await app.inject({ url: `/staff/auth/callback?code=code&state=${unknown.state}&${issuerParameter}`,
    headers: { cookie: `242staff_binding=${unknown.binding}` } });
  assert.equal(forbidden.statusCode, 403);

  const unknownBrowser = await prepareCallback(store);
  const deniedPage = await app.inject({
    url: `/staff/auth/callback?code=code&state=${unknownBrowser.state}&${issuerParameter}`,
    headers: { cookie: `242staff_binding=${unknownBrowser.binding}`, accept: 'text/html' },
  });
  assert.equal(deniedPage.statusCode, 303);
  assert.equal(deniedPage.headers.location, 'http://localhost:3000/fr/admin/login?reason=denied');
  assert.equal(cookie(deniedPage.headers, '242staff_session'), undefined);

  identity = { email: 'reviewer@example.test', subject: 'subject-two', verified: true };
  await store.bindSubject((await store.findMemberByEmail('reviewer@example.test'))!.memberId, 'subject-one');
  const foreign = await prepareCallback(store);
  const mismatch = await app.inject({ url: `/staff/auth/callback?code=code&state=${foreign.state}&${issuerParameter}`,
    headers: { cookie: `242staff_binding=${foreign.binding}` } });
  assert.equal(mismatch.statusCode, 403);

  const unverified = await prepareCallback(store);
  identity = { email: 'reviewer@example.test', subject: 'subject-one', verified: false };
  const rejected = await app.inject({ url: `/staff/auth/callback?code=code&state=${unverified.state}&${issuerParameter}`,
    headers: { cookie: `242staff_binding=${unverified.binding}` } });
  assert.equal(rejected.statusCode, 401);
});

test('a callback does not open a session if the provider requires an issuer and it is missing or wrong', async t => {
  const { app, db, store } = await setup(t);
  await addMember(db, 'reviewer@example.test', ['reviewer']);
  identity = { email: 'reviewer@example.test', subject: 'subject-one', verified: true };

  for (const issuerQuery of ['', '&iss=https%3A%2F%2Fother.example']) {
    const { state, binding } = await prepareCallback(store);
    const response = await app.inject({ url: `/staff/auth/callback?code=code&state=${state}${issuerQuery}`,
      headers: { cookie: `242staff_binding=${binding}` } });
    assert.equal(response.statusCode, 401);
    assert.equal(cookie(response.headers, '242staff_session'), undefined);
  }
});

test('a browser returns to sign-in after cancellation, an invalid callback or a failed exchange', async t => {
  const { app, db, store } = await setup(t);
  await addMember(db, 'reviewer@example.test', ['reviewer']);
  identity = { email: 'reviewer@example.test', subject: 'subject-one', verified: true };
  const headers = { accept: 'text/html' };
  const cancelled = await app.inject({
    url: '/staff/auth/callback?error=access_denied&error_description=private-description', headers,
  });
  assert.equal(cancelled.statusCode, 303);
  assert.equal(cancelled.headers.location, 'http://localhost:3000/fr/admin/login?reason=cancelled');
  assert.equal(cancelled.headers['cache-control'], 'no-store');
  assert.equal(cookie(cancelled.headers, '242staff_binding'), '');
  assert.equal(cookie(cancelled.headers, '242staff_session'), undefined);

  const attempt = await prepareCallback(store);
  const callback = `/staff/auth/callback?code=code&state=${attempt.state}`;
  const boundHeaders = { ...headers, cookie: `242staff_binding=${attempt.binding}` };
  const duplicate = await app.inject({
    url: `${callback}&${issuerParameter}&iss=https%3A%2F%2Fother.example`, headers: boundHeaders,
  });
  assert.equal(duplicate.statusCode, 303);
  assert.equal(duplicate.headers.location, 'http://localhost:3000/fr/admin/login?reason=retry');
  assert.equal(cookie(duplicate.headers, '242staff_session'), undefined);
  const valid = await app.inject({ url: `${callback}&${issuerParameter}`, headers: boundHeaders });
  assert.ok(cookie(valid.headers, '242staff_session'));

  const failedAttempt = await prepareCallback(store);
  const failed = await app.inject({
    url: `/staff/auth/callback?code=code&state=${failedAttempt.state}`,
    headers: { ...headers, cookie: `242staff_binding=${failedAttempt.binding}` },
  });
  assert.equal(failed.statusCode, 303);
  assert.equal(failed.headers.location, 'http://localhost:3000/fr/admin/login?reason=retry');
  assert.equal(failed.headers['cache-control'], 'no-store');
  assert.equal(cookie(failed.headers, '242staff_session'), undefined);
});

test('provider unavailability offers a browser retry and preserves the API error', async t => {
  const settings = { issuer: new URL(issuer), clientId, clientSecret, redirectUri: 'http://localhost:3000/staff/auth/callback' };
  const { app } = await setup(t, 'http://localhost:3000', {
    oidc: new OidcClient(settings, async () => new Response(null, { status: 503 })),
  });
  const browser = await app.inject({ url: '/staff/auth/start', headers: { accept: 'text/html' } });
  assert.equal(browser.statusCode, 303);
  assert.equal(browser.headers.location, 'http://localhost:3000/fr/admin/login?reason=unavailable');
  assert.equal(browser.headers['cache-control'], 'no-store');
  assert.equal(cookie(browser.headers, '242staff_binding'), undefined);

  const api = await app.inject('/staff/auth/start');
  assert.equal(api.statusCode, 503);
  assert.equal(api.json().error.code, 'STAFF_PROVIDER_UNAVAILABLE');
});

test('the session route is private, uncached and returns the current roles and CSRF token', async t => {
  const { app, db, store } = await setup(t);
  const anonymous = await app.inject('/staff/session');
  assert.equal(anonymous.statusCode, 401);
  assert.equal(anonymous.headers['cache-control'], 'no-store');

  const invalid = await app.inject({ url: '/staff/session', headers: { cookie: `242staff_session=${newToken()}` } });
  assert.equal(invalid.statusCode, 401);
  assert.equal(cookie(invalid.headers, '242staff_session'), '');

  const { cookie: session, memberId } = await signIn(store, db, 'both@example.test', ['reviewer', 'publisher']);
  const response = await app.inject({ url: '/staff/session', headers: { cookie: session } });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const body = response.json();
  assert.deepEqual(body.member, { id: memberId, email: 'both@example.test', roles: ['reviewer', 'publisher'] });
  assert.match(body.csrfToken, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(Date.parse(body.expiresAt) > Date.now());

  await asAdministrator(db, () => db.exec("UPDATE editorial.staff_member SET revoked_at = now() WHERE email = 'both@example.test'"));
  const revoked = await app.inject({ url: '/staff/session', headers: { cookie: session } });
  assert.equal(revoked.statusCode, 401);
});

test('an expired session is refused', async t => {
  const { app, db, store } = await setup(t);
  const { cookie: session } = await signIn(store, db, 'late@example.test', ['reviewer']);
  await asAdministrator(db, () => db.exec(`UPDATE editorial.staff_session
    SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 second'`));
  const response = await app.inject({ url: '/staff/session', headers: { cookie: session } });
  assert.equal(response.statusCode, 401);
});

test('mutations require a session, the configured origin and the CSRF token', async t => {
  const { app, db, store, config } = await setup(t);
  const { cookie: session } = await signIn(store, db, 'reviewer@example.test', ['reviewer']);
  const token = await csrf(app, session);
  const url = `/staff/records/communes/${target.id}/review`;

  const anonymous = await app.inject({ method: 'POST', url });
  assert.equal(anonymous.statusCode, 401);

  const noOrigin = await app.inject({ method: 'POST', url,
    headers: { cookie: session, 'x-242places-csrf': token } });
  assert.equal(noOrigin.statusCode, 403);

  const wrongOrigin = await app.inject({ method: 'POST', url,
    headers: { cookie: session, origin: 'https://evil.example', 'x-242places-csrf': token } });
  assert.equal(wrongOrigin.statusCode, 403);

  const noCsrf = await app.inject({ method: 'POST', url, headers: { cookie: session, origin: config.origin } });
  assert.equal(noCsrf.statusCode, 403);

  const wrongCsrf = await app.inject({ method: 'POST', url,
    headers: { cookie: session, origin: config.origin, 'x-242places-csrf': newToken() } });
  assert.equal(wrongCsrf.statusCode, 403);
});

test('a reviewer may review but never publish, and a publisher may do both', async t => {
  const { app, db, store, config } = await setup(t);
  const reviewer = await signIn(store, db, 'reviewer@example.test', ['reviewer']);
  const reviewerCsrf = await csrf(app, reviewer.cookie);
  const headers = { cookie: reviewer.cookie, origin: config.origin, 'x-242places-csrf': reviewerCsrf };
  const review = await app.inject({ method: 'POST', url: `/staff/records/communes/${target.id}/review`, headers });
  assert.equal(review.statusCode, 201);
  assert.equal(review.headers['cache-control'], 'no-store');
  assert.equal(review.json().action, 'review');
  assert.equal(review.json().targetId, target.id);
  const publish = await app.inject({ method: 'POST', url: `/staff/records/communes/${target.id}/publish`, headers });
  assert.equal(publish.statusCode, 403);

  const publisher = await signIn(store, db, 'publisher@example.test', ['publisher']);
  const publisherCsrf = await csrf(app, publisher.cookie);
  const publisherHeaders = { cookie: publisher.cookie, origin: config.origin, 'x-242places-csrf': publisherCsrf };
  for (const action of ['review', 'publish']) {
    const response = await app.inject({ method: 'POST', url: `/staff/records/communes/${target.id}/${action}`, headers: publisherHeaders });
    assert.equal(response.statusCode, 201, action);
  }
  const rows = (await db.query<{ action: string }>('SELECT action FROM editorial.staff_action ORDER BY created_at')).rows;
  assert.deepEqual(rows.map(row => row.action), ['review', 'review', 'publish']);
});

test('an action requires a known action, resource and target record', async t => {
  const { app, db, store, config } = await setup(t);
  const { cookie: session } = await signIn(store, db, 'publisher@example.test', ['publisher']);
  const headers = { cookie: session, origin: config.origin, 'x-242places-csrf': await csrf(app, session) };
  const cases = [
    [`/staff/records/communes/${target.id}/approve`, 400],
    [`/staff/records/unknown/${target.id}/review`, 404],
    ['/staff/records/communes/not-a-uuid/review', 404],
    ['/staff/records/communes/00000000-0000-4000-8000-000000000000/review', 404],
  ] as const;
  for (const [url, status] of cases) {
    const response = await app.inject({ method: 'POST', url, headers });
    assert.equal(response.statusCode, status, url);
  }
});

test('signing out revokes the session and clears the cookie', async t => {
  const { app, db, store, config } = await setup(t);
  const { cookie: session } = await signIn(store, db, 'reviewer@example.test', ['reviewer']);
  const response = await app.inject({ method: 'POST', url: '/staff/auth/sign-out',
    headers: { cookie: session, origin: config.origin, 'x-242places-csrf': await csrf(app, session) } });
  assert.equal(response.statusCode, 204);
  assert.equal(cookie(response.headers, '242staff_session'), '');
  const after = await app.inject({ url: '/staff/session', headers: { cookie: session } });
  assert.equal(after.statusCode, 401);
});

test('revocation applies to the next private action', async t => {
  const { app, db, store, config } = await setup(t);
  const { cookie: session } = await signIn(store, db, 'revoked@example.test', ['publisher']);
  const headers = { cookie: session, origin: config.origin, 'x-242places-csrf': await csrf(app, session) };
  const url = `/staff/records/communes/${target.id}/review`;
  assert.equal((await app.inject({ method: 'POST', url, headers })).statusCode, 201);
  await asAdministrator(db, () => db.exec("UPDATE editorial.staff_member SET revoked_at = now() WHERE email = 'revoked@example.test'"));
  assert.equal((await app.inject({ method: 'POST', url, headers })).statusCode, 401);
});

test('an HTTPS origin uses __Host- Secure cookies', async t => {
  const { app } = await setup(t, 'https://places.example');
  const response = await app.inject('/staff/auth/start');
  const header = setCookies(response.headers).find(value => value.startsWith('__Host-242staff_binding='));
  assert.ok(header);
  assert.match(header, /Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax/);
});

test('staff routes stay out of the public OpenAPI document', async t => {
  const { app } = await setup(t);
  const response = await app.inject('/openapi.json');
  assert.equal(response.statusCode, 200);
  assert.doesNotMatch(response.body, /\/staff/);
});

test('an invalid staff configuration answers 503 without taking the public API down', async t => {
  const app = await buildApp({ staffUnavailable: true });
  t.after(() => app.close());
  for (const url of ['/staff', '/staff/session', '/staff/auth/callback?code=x&state=y',
    `/staff/records/communes/${target.id}/review`]) {
    const response = await app.inject(url === '/staff' ? url : { method: url.includes('/records/') ? 'POST' : 'GET', url });
    assert.equal(response.statusCode, 503, url);
    assert.equal(response.headers['cache-control'], 'no-store', url);
    assert.equal(response.json().error.code, 'STAFF_UNAVAILABLE', url);
    assert.doesNotMatch(response.body, /STAFF_OIDC|postgres|secret/i, url);
  }
  const publicResponse = await app.inject('/v1/communes');
  assert.equal(publicResponse.statusCode, 200);
});

test('staff actions check the editorial reference when it is injected', async t => {
  const editorialOnlyId = '00000000-0000-4000-8000-0000000000aa';
  const records = {
    find: (resource: string, id: string) =>
      resource === 'communes' && id === editorialOnlyId ? { id, name: 'Withheld from public outputs' } : undefined,
  } as unknown as GeographicCatalog;
  const { app, db, store, config } = await setup(t, 'http://localhost:3000', { records });
  const { cookie: session } = await signIn(store, db, 'reviewer@example.test', ['reviewer']);
  const headers = { cookie: session, origin: config.origin, 'x-242places-csrf': await csrf(app, session) };
  const review = await app.inject({ method: 'POST', url: `/staff/records/communes/${editorialOnlyId}/review`, headers });
  assert.equal(review.statusCode, 201, 'a record absent from the public catalog is reviewable');
  const unknown = await app.inject({
    method: 'POST', url: '/staff/records/communes/00000000-0000-4000-8000-0000000000bb/review', headers,
  });
  assert.equal(unknown.statusCode, 404);
});

test('moderation requires a live reviewer session, same origin and CSRF', async t => {
  const id = 'be83c679-2667-4935-9dad-0f63456298ad';
  const requestId = '05d80510-ca0a-4fee-ae4f-44f17e3a8173';
  const createdAt = new Date('2026-12-15T00:00:00Z');
  const proposal = { type: 'correction', title: 'Synthetic correction', description: 'Transcription',
    source: 'Synthetic evidence', placeId: id, permission: true } as const;
  const row = { id, proposal, status: 'pending' as const, createdAt, revision: 1 };
  const actions: Array<{ id: string; actor: string; revision: number }> = [];
  const { app, db, store } = await setup(t, 'http://localhost:3000', {
    staffCatalog: {
      pois: async () => ({items:[],total:0}), categories: async () => [], addCategory: async () => 'created',
      renameCategory: async () => 'updated',
      deleteCategory: async (_, code) => code === 'hotel' ? 'in-use' : 'deleted',
      list: async () => ({ items: [], total: 0 }),
      source: async target => target === id ? { source: 'Synthetic evidence' } : undefined,
      setArchived: async () => 'forbidden',
    },
    moderation: {
      list: async () => ({ rows: [{ ...row, photoSlots: [] }], total: 1 }),
      detail: async () => ({ ...row, proposal:{...proposal,type:'new-poi',location:{latitude:0,longitude:15,role:'centre'},address:'Test'}, history: [] }),
      photo: async () => undefined,
      setPhotoRemoved: async () => 'not-found',
      decide: async (id, actor, input) => {
        actions.push({ id, actor, revision: input.revision });
        return input.revision === 1 ? 'accepted' : 'conflict';
      },
    },
  });
  const listUrl = '/staff/contributions';
  const catalogDetail = '/staff/catalog/' + id;
  assert.equal((await app.inject(catalogDetail)).statusCode, 401);
  const url = '/staff/contributions/' + id + '/decision';
  const payload = { decision: 'approve', reason: 'Source checked', revision: 1, requestId };
  assert.equal((await app.inject(listUrl)).statusCode, 401);
  const signedIn = await signIn(store, db, 'moderator@example.test', ['reviewer']);
  const sessionHeaders = { cookie: signedIn.cookie, origin: 'http://localhost:3000' };
  const editor = await signIn(store, db, 'categories@example.test', ['publisher']);
  const headersFor = async (cookie:string) => ({cookie, origin:sessionHeaders.origin,'x-242places-csrf':await csrf(app,cookie)});
  const categories = '/staff/poi-categories';
  const publisherHeaders = await headersFor(editor.cookie);
  assert.equal((await app.inject({method:'DELETE',url:categories+'/hotel',headers:await headersFor(signedIn.cookie)})).statusCode,403);
  assert.equal((await app.inject({method:'DELETE',url:categories+'/hotel',headers:publisherHeaders})).statusCode,409);
  assert.equal((await app.inject({method:'DELETE',url:categories+'/other',headers:publisherHeaders})).statusCode,204);
  assert.equal((await app.inject({method:'PATCH',url:categories+'/hotel',headers:publisherHeaders,payload:{locale:'fr',name:'Hôtel'}})).statusCode,204);
  const created = await app.inject({method:'POST',url:categories,headers:publisherHeaders,payload:{code:'essai',name:'Essai'}});
  assert.deepEqual(created.json(),{code:'essai',fr:'Essai',en:'Essai'});
  const record = await app.inject({ url: catalogDetail, headers: sessionHeaders });
  assert.equal(record.statusCode, 200);
  assert.equal(record.headers['cache-control'], 'no-store');
  assert.deepEqual(record.json(), { source: 'Synthetic evidence' });
  assert.equal((await app.inject({ url: '/staff/catalog/invalid', headers: sessionHeaders })).statusCode, 404);
  const list = await app.inject({ url: listUrl, headers: sessionHeaders });
  assert.equal(list.statusCode, 200);
  assert.equal(list.headers['cache-control'], 'no-store');
  assert.deepEqual(list.json().items, [{ id, title: proposal.title, type: proposal.type, status: row.status,
    createdAt: createdAt.toISOString(), photoSlots: [] }]);
  const detail = await app.inject({ url: listUrl + '/' + id, headers: sessionHeaders });
  assert.equal(detail.statusCode, 200);
  assert.equal(detail.json().source, proposal.source);
  assert.deepEqual(detail.json().location,{latitude:0,longitude:15,role:'centre'});
  assert.equal(detail.json().address,'Test');
  assert.equal((await app.inject({url:'/staff/pois',headers:sessionHeaders})).statusCode,200);
  assert.equal((await app.inject({ method: 'POST', url, payload, headers: sessionHeaders })).statusCode, 403);
  const headers = { ...sessionHeaders, 'x-242places-csrf': await csrf(app, signedIn.cookie) };
  assert.equal((await app.inject({ method: 'POST', url, payload, headers: { ...headers, origin: 'https://other.example' } })).statusCode, 403);
  const optional = {decision:'approve',revision:1,requestId};
  assert.equal((await app.inject({method:'POST',url,headers,payload:{...optional,decision:'reject'}})).statusCode,400);
  assert.equal((await app.inject({ method: 'POST', url, payload:optional, headers })).statusCode, 204);
  assert.deepEqual(actions, [{ id, actor: signedIn.memberId, revision: 1 }]);
  assert.equal((await app.inject({ method: 'POST', url, payload: { ...payload, revision: 2 }, headers })).statusCode, 409);
  await store.endSession(digest(signedIn.token));
  assert.equal((await app.inject({ url: listUrl, headers })).statusCode, 401);
});

test('an external submission advances to approved only through private review', async t => {
  const database = await createEditorialDatabase();
  t.after(() => database.close());
  await database.exec(await readFile(new URL('../../../database/migrations/004_editorial_reference.sql', import.meta.url), 'utf8'));
  await database.exec('CREATE ROLE places_intake NOLOGIN');
  for (const file of ['006_contributions.sql', '007_contribution_review.sql', '009_contribution_photos.sql', '011_staff_place_drafts.sql', '014_contribution_photo_uploads.sql']) {
    await database.exec(await readFile(new URL(`../../../database/migrations/${file}`, import.meta.url), 'utf8'));
  }
  const origin = 'http://localhost:3000';
  const config = readStaffAccessConfig({
    STAFF_OIDC_CLIENT_ID: clientId, STAFF_OIDC_CLIENT_SECRET: clientSecret,
    STAFF_PUBLIC_ORIGIN: origin, STAFF_OIDC_ISSUER: issuer,
    EDITORIAL_DATABASE_URL: 'postgres://editor:synthetic-password@127.0.0.1:5432/places',
  })!;
  const store = new PgStaffStore(database);
  const app = await buildApp({
    contributions: { store: postgresContributions(database), receiptSecret: 'test-secret-for-receipts' },
    staff: { config, store, oidc: new OidcClient(config, oidcFetch), moderation: postgresModeration(database) },
  });
  t.after(() => app.close());

  const submitted = await asRole(database, 'places_intake', () => app.inject({
    method: 'POST', url: '/v1/contributions',
    headers: { 'idempotency-key': '18bc9729-185a-4e09-8cc8-b912d8020ada' },
    payload: { type: 'correction', placeId: target.id, title: 'Synthetic correction',
      description: 'Test the editorial decision', source: 'Synthetic gazette', permission: true },
  }));
  assert.equal(submitted.statusCode, 201);
  const receipt = submitted.json();
  async function receivedStatus() {
    const response = await asRole(database, 'places_intake', () => app.inject({
      method: 'POST', url: '/v1/contributions/status', payload: receipt,
    }));
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
    return response.json();
  }
  assert.deepEqual(await receivedStatus(), { status: 'pending' });
  const signedIn = await signIn(store, database, 'moderator@example.test', ['reviewer']);
  await database.exec('SET ROLE places_editor');
  const headers = { origin, cookie: signedIn.cookie, 'x-242places-csrf': await csrf(app, signedIn.cookie) };
  const targetPath = '/staff/contributions/' + receipt.id;
  const dossier = await app.inject({ url: targetPath, headers });
  assert.equal(dossier.json().source, 'Synthetic gazette');
  assert.equal(dossier.json().trackingToken, undefined);
  assert.equal(dossier.json().comparison[0].current, target.name);

  const countryId = crypto.randomUUID();
  const departmentId = crypto.randomUUID();
  const parentId = crypto.randomUUID();
  const proposalId = crypto.randomUUID();
  await asAdministrator(database, async () => {
    await database.query('INSERT INTO editorial.place_identity VALUES ($1), ($2), ($3), ($4)',
      [countryId, departmentId, target.id, parentId]);
    await database.query(`INSERT INTO editorial.administrative_unit(id, kind, name, parent_id, parent_kind)
      VALUES ($1,'country','Test',NULL,NULL), ($2,'department','Test',$1,'country'),
             ($3,'commune','Internal rename',$2,'department'), ($4,'neighborhood','Staff locality',$3,'commune')`,
      [countryId, departmentId, target.id, parentId]);
    await database.query(`INSERT INTO editorial.contribution
      (id, request_digest, payload_digest, tracking_digest, expires_at, proposal)
      VALUES ($1,repeat('a',64),repeat('b',64),repeat('c',64),now(),$2)`,
      [proposalId, { type: 'new-poi', parentId, title: 'Test hotel' }]);
  });
  const child = await app.inject({ url: '/staff/contributions/' + proposalId, headers });
  const updated = await app.inject({ url: targetPath, headers });
  assert.deepEqual([child.json().parentLabel, updated.json().comparison[0].current],
    ['Staff locality', 'Internal rename']);
  const decision = await app.inject({
    method: 'POST', url: targetPath + '/decision', headers,
    payload: { decision: 'approve', reason: 'Source checked', revision: dossier.json().revision,
      requestId: '37a84175-856b-4844-adb3-d3853fc2c57a' },
  });
  assert.equal(decision.statusCode, 204);
  await database.exec('RESET ROLE');
  assert.deepEqual(await receivedStatus(), { status: 'approved' });
  const publicPlace = await app.inject('/v1/places/' + target.id);
  assert.equal(publicPlace.statusCode, 200);
  assert.doesNotMatch(publicPlace.body, /Synthetic correction|Synthetic gazette|Internal rename/);
});
