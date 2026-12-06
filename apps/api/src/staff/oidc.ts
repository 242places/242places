import { createPublicKey, verify as verifySignature, type KeyObject } from 'node:crypto';

/** Settings needed by the OpenID Connect authorization-code flow with PKCE. */
export interface OidcSettings {
  issuer: URL;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** When set, the identity token must carry this Google Workspace `hd` claim. */
  allowedDomain?: string;
}

/** The verified identity of an allowlisted staff member. */
export interface OidcClaims {
  subject: string;
  email: string;
}

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

const CLOCK_SKEW_SECONDS = 60;
const JWKS_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

/** A sign-in failure whose message is safe to show: it never contains a token or a secret. */
export class OidcError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OidcError';
  }
}

function loopback(url: URL): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

/** Identity-provider endpoints must be HTTPS, or plain HTTP only when the configured issuer is loopback. */
function trustedEndpoint(value: unknown, allowInsecure: boolean): string {
  if (typeof value !== 'string') throw new OidcError('The identity provider metadata is incomplete.');
  let url: URL;
  try { url = new URL(value); } catch { throw new OidcError('The identity provider metadata is invalid.'); }
  const secure = url.protocol === 'https:' || (allowInsecure && url.protocol === 'http:' && loopback(url));
  if (!secure || url.username || url.password) throw new OidcError('The identity provider metadata is invalid.');
  return url.toString();
}

function decodeJson(segment: string): unknown {
  try { return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')); } catch { return undefined; }
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

function sameIssuer(left: string, right: string): boolean {
  return left.replace(/\/$/, '') === right.replace(/\/$/, '');
}

export class OidcClient {
  readonly #settings: OidcSettings;
  readonly #fetch: FetchLike;
  #discovery: Promise<Discovery> | undefined;
  #keys: { keys: Map<string, KeyObject>; fetchedAt: number } | undefined;

  constructor(settings: OidcSettings, fetchImpl: FetchLike = fetch) {
    this.#settings = settings;
    this.#fetch = fetchImpl;
  }

  /** The provider authorization URL for one sign-in attempt. */
  async authorizationUrl(input: { state: string; nonce: string; codeChallenge: string }): Promise<string> {
    const discovery = await this.#discover();
    const url = new URL(discovery.authorization_endpoint);
    url.searchParams.set('client_id', this.#settings.clientId);
    url.searchParams.set('redirect_uri', this.#settings.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', input.state);
    url.searchParams.set('nonce', input.nonce);
    url.searchParams.set('code_challenge', input.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    // Only optimizes the account chooser; the `hd` claim is what is checked after the exchange.
    if (this.#settings.allowedDomain) url.searchParams.set('hd', this.#settings.allowedDomain);
    return url.toString();
  }

  /** Exchanges an authorization code and verifies the identity token against the attempt nonce. */
  async exchange(input: { code: string; codeVerifier: string; nonce: string }): Promise<OidcClaims> {
    const discovery = await this.#discover();
    const response = await this.#fetch(discovery.token_endpoint, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: input.code,
        redirect_uri: this.#settings.redirectUri,
        client_id: this.#settings.clientId,
        client_secret: this.#settings.clientSecret,
        code_verifier: input.codeVerifier,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new OidcError('The identity provider rejected the sign-in.');
    const body = object(await response.json().catch(() => undefined));
    if (typeof body?.id_token !== 'string') throw new OidcError('The identity provider returned no identity token.');
    return this.#verifyIdToken(body.id_token, discovery, input.nonce);
  }

  async #discover(): Promise<Discovery> {
    this.#discovery ??= this.#loadDiscovery();
    try {
      return await this.#discovery;
    } catch (error) {
      this.#discovery = undefined;
      throw error;
    }
  }

  async #loadDiscovery(): Promise<Discovery> {
    const issuer = this.#settings.issuer.toString().replace(/\/$/, '');
    const response = await this.#fetch(`${issuer}/.well-known/openid-configuration`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new OidcError('The identity provider is unavailable.');
    const body = object(await response.json().catch(() => undefined));
    if (typeof body?.issuer !== 'string' || !sameIssuer(body.issuer, issuer)) {
      throw new OidcError('The identity provider metadata is invalid.');
    }
    const insecure = this.#settings.issuer.protocol === 'http:';
    return {
      issuer: body.issuer,
      authorization_endpoint: trustedEndpoint(body.authorization_endpoint, insecure),
      token_endpoint: trustedEndpoint(body.token_endpoint, insecure),
      jwks_uri: trustedEndpoint(body.jwks_uri, insecure),
    };
  }

  async #publicKey(kid: string, jwksUri: string): Promise<KeyObject> {
    let cached = this.#keys;
    if (!cached || Date.now() - cached.fetchedAt >= JWKS_TTL_MS || !cached.keys.has(kid)) {
      const response = await this.#fetch(jwksUri, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new OidcError('The identity provider keys are unavailable.');
      const body = object(await response.json().catch(() => undefined));
      const keys = new Map<string, KeyObject>();
      if (Array.isArray(body?.keys)) {
        for (const candidate of body.keys) {
          const jwk = object(candidate);
          if (jwk?.kty !== 'RSA' || typeof jwk.kid !== 'string') continue;
          if (jwk.use !== undefined && jwk.use !== 'sig') continue;
          if (jwk.alg !== undefined && jwk.alg !== 'RS256') continue;
          try { keys.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' })); } catch { /* skip an unusable key */ }
        }
      }
      cached = { keys, fetchedAt: Date.now() };
      this.#keys = cached;
    }
    const key = cached.keys.get(kid);
    if (!key) throw new OidcError('The identity provider key is unknown.');
    return key;
  }

  async #verifyIdToken(token: string, discovery: Discovery, nonce: string): Promise<OidcClaims> {
    const parts = token.split('.');
    if (parts.length !== 3) throw new OidcError('The identity token is malformed.');
    const [encodedHeader, encodedPayload, encodedSignature] = parts as [string, string, string];
    const header = object(decodeJson(encodedHeader));
    if (header?.alg !== 'RS256' || typeof header.kid !== 'string') {
      throw new OidcError('The identity token algorithm is not accepted.');
    }
    const key = await this.#publicKey(header.kid, discovery.jwks_uri);
    const signatureValid = verifySignature('RSA-SHA256', Buffer.from(`${encodedHeader}.${encodedPayload}`, 'ascii'),
      key, Buffer.from(encodedSignature, 'base64url'));
    if (!signatureValid) throw new OidcError('The identity token signature is invalid.');
    const payload = object(decodeJson(encodedPayload));
    if (!payload) throw new OidcError('The identity token payload is malformed.');
    const now = Math.floor(Date.now() / 1000);
    if (payload.iss !== discovery.issuer) throw new OidcError('The identity token issuer is invalid.');
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audiences.includes(this.#settings.clientId)) throw new OidcError('The identity token audience is invalid.');
    if (audiences.length > 1 && payload.azp !== this.#settings.clientId) {
      throw new OidcError('The identity token authorized party is invalid.');
    }
    if (typeof payload.exp !== 'number' || payload.exp <= now - CLOCK_SKEW_SECONDS) {
      throw new OidcError('The identity token has expired.');
    }
    if (typeof payload.iat !== 'number' || payload.iat > now + CLOCK_SKEW_SECONDS) {
      throw new OidcError('The identity token was issued in the future.');
    }
    if (typeof payload.nbf === 'number' && payload.nbf > now + CLOCK_SKEW_SECONDS) {
      throw new OidcError('The identity token is not valid yet.');
    }
    if (payload.nonce !== nonce) throw new OidcError('The identity token nonce is invalid.');
    if (this.#settings.allowedDomain !== undefined && payload.hd !== this.#settings.allowedDomain) {
      throw new OidcError('The identity token hosted domain is not allowed.');
    }
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      throw new OidcError('The identity token subject is missing.');
    }
    if (typeof payload.email !== 'string' || payload.email.trim().length === 0 || payload.email_verified !== true) {
      throw new OidcError('The identity provider did not verify an e-mail address.');
    }
    return { subject: payload.sub, email: payload.email.trim().toLowerCase() };
  }
}
