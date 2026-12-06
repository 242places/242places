import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { OidcClient, OidcError, type FetchLike } from '../src/staff/oidc.ts';

const issuer = 'https://issuer.example';
const clientId = 'synthetic-client';
const clientSecret = 'synthetic-secret-value';
const redirectUri = 'https://places.example/staff/auth/callback';
const kid = 'key-one';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
const nonce = 'synthetic-nonce';

const settings = { issuer: new URL(issuer), clientId, clientSecret, redirectUri };

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function idToken(claims: Record<string, unknown>, header: Record<string, unknown> = { alg: 'RS256', kid, typ: 'JWT' },
  key = privateKey): string {
  const input = `${encode(header)}.${encode(claims)}`;
  return `${input}.${sign('RSA-SHA256', Buffer.from(input), key).toString('base64url')}`;
}

function tokenResponse(idTokenValue: string): Response {
  return Response.json({ access_token: 'synthetic-access-token', token_type: 'Bearer', expires_in: 3600, id_token: idTokenValue });
}

function claims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: issuer, aud: clientId, sub: 'subject-one', email: 'Reviewer@Example.test', email_verified: true,
    nonce, iat: now, exp: now + 300, ...overrides,
  };
}

interface FakeOptions {
  discovery?: Record<string, unknown>;
  keys?: Record<string, unknown>[];
  token?: (body: URLSearchParams) => Response;
  counts?: { jwks: number; discovery: number };
}

function fakeFetch(options: FakeOptions = {}): FetchLike {
  const counts = options.counts ?? { jwks: 0, discovery: 0 };
  return async (input, init) => {
    const url = String(input);
    if (url === `${issuer}/.well-known/openid-configuration`) {
      counts.discovery++;
      return Response.json(options.discovery ?? {
        issuer, authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'], subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'], token_endpoint_auth_methods_supported: ['client_secret_post'],
      });
    }
    if (url === `${issuer}/jwks`) {
      counts.jwks++;
      return Response.json({ keys: options.keys ?? [{ ...jwk, kid, kty: 'RSA', use: 'sig', alg: 'RS256' }] });
    }
    if (url === `${issuer}/token`) {
      const body = new URLSearchParams(String(init?.body ?? ''));
      return options.token?.(body) ?? Response.json({
        access_token: 'synthetic-access-token', token_type: 'Bearer', expires_in: 3600, id_token: idToken(claims()),
      });
    }
    return new Response('not found', { status: 404 });
  };
}

test('the authorization URL carries the client, PKCE, state and nonce', async () => {
  const client = new OidcClient(settings, fakeFetch());
  const url = new URL(await client.authorizationUrl({ state: 'state-value', nonce: 'nonce-value', codeChallenge: 'challenge-value' }));
  assert.equal(url.origin + url.pathname, `${issuer}/authorize`);
  assert.equal(url.searchParams.get('client_id'), clientId);
  assert.equal(url.searchParams.get('redirect_uri'), redirectUri);
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('scope'), 'openid email profile');
  assert.equal(url.searchParams.get('state'), 'state-value');
  assert.equal(url.searchParams.get('nonce'), 'nonce-value');
  assert.equal(url.searchParams.get('code_challenge'), 'challenge-value');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
});

test('a valid identity token yields the normalized verified e-mail and subject', async () => {
  let sent: URLSearchParams | undefined;
  const client = new OidcClient(settings, fakeFetch({ token: body => {
    sent = body;
    return tokenResponse(idToken(claims()));
  } }));
  assert.deepEqual(await client.exchange({ code: 'code-value', codeVerifier: 'verifier-value', nonce }),
    { subject: 'subject-one', email: 'reviewer@example.test' });
  assert.equal(sent?.get('grant_type'), 'authorization_code');
  assert.equal(sent?.get('code'), 'code-value');
  assert.equal(sent?.get('code_verifier'), 'verifier-value');
  assert.equal(sent?.get('redirect_uri'), redirectUri);
  assert.equal(sent?.get('client_id'), clientId);
  assert.equal(sent?.get('client_secret'), clientSecret);
});

test('the identity token must match issuer, audience, nonce, lifetime, signature and verified e-mail', async () => {
  const now = Math.floor(Date.now() / 1000);
  const cases: [string, Record<string, unknown>, Record<string, unknown>?][] = [
    ['issuer', claims({ iss: 'https://other.example' })],
    ['audience', claims({ aud: 'other-client' })],
    ['authorized party', claims({ aud: [clientId, 'other-client'], azp: 'other-client' })],
    ['expired', claims({ exp: now - 120 })],
    ['issued in the future', claims({ iat: now + 120 })],
    ['not valid yet', claims({ nbf: now + 120 })],
    ['nonce', claims({ nonce: 'other-nonce' })],
    ['subject', claims({ sub: '' })],
    ['e-mail verification', claims({ email_verified: false })],
    ['missing e-mail', claims({ email: undefined })],
    ['algorithm', claims(), { alg: 'HS256', kid }],
    ['key', claims(), { alg: 'RS256', kid: 'unknown-key' }],
  ];
  for (const [label, payload, header] of cases) {
    const client = new OidcClient(settings, fakeFetch({
      token: () => tokenResponse(idToken(payload, header)),
    }));
    await assert.rejects(client.exchange({ code: 'code', codeVerifier: 'verifier', nonce }), OidcError, label);
  }
});

test('a token signed by another key is refused', async () => {
  const { privateKey: other } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const client = new OidcClient(settings, fakeFetch({
    token: () => tokenResponse(idToken(claims(), { alg: 'RS256', kid }, other)),
  }));
  await assert.rejects(client.exchange({ code: 'code', codeVerifier: 'verifier', nonce }), OidcError);
});

test('an unknown key is refused instead of skipping the signature check', async () => {
  const client = new OidcClient(settings, fakeFetch({
    token: () => tokenResponse(idToken(claims(), { alg: 'RS256', kid: 'unknown-key' })),
  }));
  await assert.rejects(client.exchange({ code: 'code', codeVerifier: 'verifier', nonce }), OidcError);
});

test('the provider discovery and keys are cached between sign-ins', async () => {
  const counts = { jwks: 0, discovery: 0 };
  const client = new OidcClient(settings, fakeFetch({ counts }));
  await client.exchange({ code: 'code', codeVerifier: 'verifier', nonce });
  await client.exchange({ code: 'code', codeVerifier: 'verifier', nonce });
  assert.equal(counts.jwks, 1);
  assert.equal(counts.discovery, 1);
});

test('provider failures expose no secret or token', async () => {
  const failingToken = new OidcClient(settings, fakeFetch({
    token: () => new Response(JSON.stringify({ error: 'invalid_grant', error_description: clientSecret }), { status: 400 }),
  }));
  await assert.rejects(failingToken.exchange({ code: 'code', codeVerifier: 'verifier', nonce }), error => {
    assert.ok(error instanceof OidcError);
    assert.doesNotMatch(error.message, new RegExp(clientSecret));
    assert.doesNotMatch(error.message, /code|verifier/i);
    assert.equal(typeof error.providerError, 'string');
    assert.ok(error.providerError.length > 0);
    assert.doesNotMatch(error.providerError, new RegExp(clientSecret));
    return true;
  });

  const failingDiscovery = new OidcClient(settings, async () => new Response('unavailable', { status: 503 }));
  await assert.rejects(failingDiscovery.authorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' }), OidcError);
});

test('the discovery document must name the configured issuer and secure endpoints', async () => {
  for (const discovery of [
    { issuer: 'https://other.example', authorization_endpoint: `${issuer}/a`, token_endpoint: `${issuer}/t`, jwks_uri: `${issuer}/j` },
    { issuer, authorization_endpoint: 'http://issuer.example/a', token_endpoint: `${issuer}/t`, jwks_uri: `${issuer}/j` },
  ]) {
    const client = new OidcClient(settings, fakeFetch({ discovery }));
    await assert.rejects(client.authorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' }), OidcError);
  }
  const brokenTokenEndpoint = new OidcClient(settings, fakeFetch({
    discovery: { issuer, authorization_endpoint: `${issuer}/a`, token_endpoint: 'not a url', jwks_uri: `${issuer}/j` },
  }));
  await assert.rejects(brokenTokenEndpoint.exchange({ code: 'code', codeVerifier: 'verifier', nonce }), OidcError);
});

test('a hosted domain is pinned through the hd claim when configured', async () => {
  const pinned = { ...settings, allowedDomain: 'example.com' };
  const url = new URL(await new OidcClient(pinned, fakeFetch())
    .authorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' }));
  assert.equal(url.searchParams.get('hd'), 'example.com');

  for (const [label, hd, accepted] of [
    ['matching domain', 'example.com', true],
    ['absent hd, a consumer account', undefined, false],
    ['another domain', 'evil.example', false],
  ] as const) {
    const client = new OidcClient(pinned, fakeFetch({
      token: () => tokenResponse(idToken(claims(hd === undefined ? {} : { hd }))),
    }));
    if (accepted) {
      assert.deepEqual(await client.exchange({ code: 'code', codeVerifier: 'verifier', nonce }),
        { subject: 'subject-one', email: 'reviewer@example.test' }, label);
    } else {
      await assert.rejects(client.exchange({ code: 'code', codeVerifier: 'verifier', nonce }), OidcError, label);
    }
  }

  const unpinned = new OidcClient(settings, fakeFetch());
  const unpinnedUrl = new URL(await unpinned.authorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' }));
  assert.equal(unpinnedUrl.searchParams.get('hd'), null);
  assert.deepEqual(await unpinned.exchange({ code: 'code', codeVerifier: 'verifier', nonce }),
    { subject: 'subject-one', email: 'reviewer@example.test' });
});
