import * as client from 'openid-client';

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

const REQUEST_TIMEOUT_SECONDS = 10;
/** Tolerated clock skew for the `iat` sanity check; the library has its own tolerance for `exp`/`nbf`. */
const CLOCK_SKEW_SECONDS = 60;

/** A sign-in failure whose message is safe to show: it never contains a token or a secret. */
export class OidcError extends Error {
  /** The class name of the provider failure, safe to log: never its message. */
  readonly providerError: string;

  constructor(message: string, providerError = 'unknown') {
    super(message);
    this.name = 'OidcError';
    this.providerError = providerError;
  }
}

/**
 * Google OIDC authorization-code flow on top of `openid-client` (the library approved for
 * #58), which performs discovery, PKCE, state/nonce checks and ID token verification
 * (signature through JWKS, `iss`, `aud`, `azp`, `exp`, `nbf`, `nonce`). This class adds the
 * 242places policy on top: an allowlisted verified e-mail, an optional `hd` pin and a
 * rejection of tokens issued in the future.
 */
export class OidcClient {
  readonly #settings: OidcSettings;
  readonly #fetch: FetchLike;
  #configuration: Promise<client.Configuration> | undefined;

  constructor(settings: OidcSettings, fetchImpl: FetchLike = fetch) {
    this.#settings = settings;
    this.#fetch = fetchImpl;
  }

  /** The provider authorization URL for one sign-in attempt. */
  async authorizationUrl(input: { state: string; nonce: string; codeChallenge: string }): Promise<string> {
    const configuration = await this.#configurationOrThrow();
    const parameters: Record<string, string> = {
      redirect_uri: this.#settings.redirectUri,
      scope: 'openid email profile',
      state: input.state,
      nonce: input.nonce,
      code_challenge: input.codeChallenge,
      code_challenge_method: 'S256',
    };
    // Only optimizes the account chooser; the `hd` claim is what is checked after the exchange.
    if (this.#settings.allowedDomain) parameters.hd = this.#settings.allowedDomain;
    try {
      return client.buildAuthorizationUrl(configuration, parameters).toString();
    } catch (error) {
      throw safeError(error);
    }
  }

  /** Exchanges an authorization code and verifies the identity token against the attempt nonce. */
  async exchange(input: {
    code: string;
    codeVerifier: string;
    nonce: string;
    responseIssuer?: string | undefined;
  }): Promise<OidcClaims> {
    const configuration = await this.#configurationOrThrow();
    const currentUrl = new URL(this.#settings.redirectUri);
    currentUrl.searchParams.set('code', input.code);
    if (input.responseIssuer !== undefined) currentUrl.searchParams.set('iss', input.responseIssuer);
    let tokens;
    try {
      tokens = await client.authorizationCodeGrant(configuration, currentUrl, {
        pkceCodeVerifier: input.codeVerifier,
        expectedNonce: input.nonce,
        idTokenExpected: true,
      });
    } catch (error) {
      throw safeError(error);
    }
    const claims = tokens.claims();
    if (!claims) throw new OidcError('The identity provider returned no identity token.');
    if (typeof claims.sub !== 'string' || claims.sub.length === 0) {
      throw new OidcError('The identity token subject is missing.');
    }
    if (typeof claims.iat === 'number' && claims.iat > Math.floor(Date.now() / 1000) + CLOCK_SKEW_SECONDS) {
      throw new OidcError('The identity token was issued in the future.');
    }
    if (this.#settings.allowedDomain !== undefined && claims.hd !== this.#settings.allowedDomain) {
      throw new OidcError('The identity token hosted domain is not allowed.');
    }
    if (typeof claims.email !== 'string' || claims.email.trim().length === 0 || claims.email_verified !== true) {
      throw new OidcError('The identity provider did not verify an e-mail address.');
    }
    return { subject: claims.sub, email: claims.email.trim().toLowerCase() };
  }

  async #configurationOrThrow(): Promise<client.Configuration> {
    this.#configuration ??= this.#discover();
    try {
      return await this.#configuration;
    } catch (error) {
      // A transient provider failure is retried on the next sign-in.
      this.#configuration = undefined;
      throw safeError(error);
    }
  }

  #discover(): Promise<client.Configuration> {
    const options: client.DiscoveryRequestOptions = {
      timeout: REQUEST_TIMEOUT_SECONDS,
      [client.customFetch]: (url, init) => this.#fetch(url, init as RequestInit),
      // The configuration only allows a loopback http issuer for local development.
      ...(this.#settings.issuer.protocol === 'http:' ? { execute: [client.allowInsecureRequests] } : {}),
    };
    return client.discovery(
      this.#settings.issuer,
      this.#settings.clientId,
      undefined,
      client.ClientSecretPost(this.#settings.clientSecret),
      options,
    ).then(configuration => {
      // Verify the ID token signature against the JWKS, not only its claims over the TLS channel.
      client.enableNonRepudiationChecks(configuration);
      return configuration;
    });
  }
}

/** Maps library failures to one safe message: no token, verifier, secret or provider detail escapes. */
function safeError(error: unknown): OidcError {
  if (error instanceof OidcError) return error;
  const providerError = error instanceof Error ? error.name : 'unknown';
  if (error instanceof client.AuthorizationResponseError || error instanceof client.ResponseBodyError) {
    return new OidcError('The identity provider rejected the sign-in.', providerError);
  }
  return new OidcError('The identity provider request failed.', providerError);
}
