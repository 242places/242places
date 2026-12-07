import { positiveInteger } from '../config.ts';

/** Settings for the optional staff sign-in. The API publishes no staff route without them. */
export interface StaffAccessConfig {
  issuer: URL;
  /** True only for a loopback `http:` issuer, so a local test provider can be used. */
  allowInsecureIssuer: boolean;
  clientId: string;
  clientSecret: string;
  /** Public origin of the site as seen by the browser, for example `https://places.example`. */
  origin: string;
  redirectUri: string;
  databaseUrl: string;
  sessionTtlSeconds: number;
  secureCookies: boolean;
  /** The Google Workspace domain pinned through the `hd` claim, when the staff accounts belong to one. */
  allowedDomain?: string;
}

const REQUIRED = ['STAFF_OIDC_CLIENT_ID', 'STAFF_OIDC_CLIENT_SECRET', 'STAFF_PUBLIC_ORIGIN', 'EDITORIAL_DATABASE_URL'] as const;
const OPTIONAL = ['STAFF_OIDC_ISSUER', 'STAFF_SESSION_TTL_SECONDS', 'STAFF_OIDC_ALLOWED_DOMAIN'] as const;
const GOOGLE_ISSUER = 'https://accounts.google.com';
const DEFAULT_SESSION_SECONDS = 8 * 60 * 60;
const CALLBACK_PATH = '/staff/auth/callback';

function present(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

function loopback(url: URL): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

/** An HTTPS URL, or an HTTP URL on a loopback host, without credentials, query or fragment. */
function transportUrl(value: string, name: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(`Invalid ${name}: expected an https:// URL`); }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && loopback(url));
  if (!secure || url.username || url.password || url.search || url.hash) {
    throw new Error(`Invalid ${name}: expected an https:// URL, or http:// on a loopback host, without credentials, query or fragment`);
  }
  return url;
}

function publicOrigin(value: string): URL {
  const url = transportUrl(value, 'STAFF_PUBLIC_ORIGIN');
  if (url.pathname !== '/') throw new Error('Invalid STAFF_PUBLIC_ORIGIN: expected an origin without a path');
  return url;
}

function databaseUrl(value: string): string {
  // The value carries credentials: never include it in an error message.
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('Invalid EDITORIAL_DATABASE_URL: expected a postgres:// URL'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) {
    throw new Error('Invalid EDITORIAL_DATABASE_URL: expected a postgres:// URL');
  }
  return value;
}

const DOMAIN = /^(?!-)[a-z0-9-]{1,63}(?<!-)(?:\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

/** A Google Workspace domain, compared by the `hd` claim: lower case, no scheme, path or spaces. */
function hostedDomain(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const domain = value.trim().toLowerCase();
  if (!DOMAIN.test(domain)) throw new Error('Invalid STAFF_OIDC_ALLOWED_DOMAIN: expected a domain such as example.com');
  return domain;
}

/**
 * Reads the staff sign-in settings. Returns `undefined` when no staff variable is set, which keeps the public
 * API exactly as it is. A partial configuration is a deployment mistake, so it throws instead of silently
 * leaving staff access off.
 */
export function readStaffAccessConfig(env: NodeJS.ProcessEnv): StaffAccessConfig | undefined {
  const touched = [...REQUIRED, ...OPTIONAL].some(name => present(env, name) !== undefined);
  if (!touched) return undefined;
  const missing = REQUIRED.filter(name => present(env, name) === undefined).sort();
  if (missing.length) throw new Error(`Incomplete staff access configuration: set ${missing.join(', ')}`);

  const origin = publicOrigin(present(env, 'STAFF_PUBLIC_ORIGIN')!);
  const issuer = transportUrl(present(env, 'STAFF_OIDC_ISSUER') ?? GOOGLE_ISSUER, 'STAFF_OIDC_ISSUER');
  const allowedDomain = hostedDomain(present(env, 'STAFF_OIDC_ALLOWED_DOMAIN'));
  return {
    issuer,
    allowInsecureIssuer: issuer.protocol === 'http:',
    clientId: present(env, 'STAFF_OIDC_CLIENT_ID')!,
    clientSecret: present(env, 'STAFF_OIDC_CLIENT_SECRET')!,
    origin: origin.origin,
    redirectUri: `${origin.origin}${CALLBACK_PATH}`,
    databaseUrl: databaseUrl(present(env, 'EDITORIAL_DATABASE_URL')!),
    sessionTtlSeconds: positiveInteger(present(env, 'STAFF_SESSION_TTL_SECONDS'), DEFAULT_SESSION_SECONDS,
      'STAFF_SESSION_TTL_SECONDS', 24 * 60 * 60, 5 * 60),
    secureCookies: origin.protocol === 'https:',
    ...(allowedDomain === undefined ? {} : { allowedDomain }),
  };
}
