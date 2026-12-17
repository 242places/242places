import { registerStaffCatalog, type postgresStaffCatalog } from './catalog.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { RESOURCE_NAMES, type GeographicCatalog, type ResourceName } from '242places';
import type { StaffAccessConfig } from './config.ts';
import { readCookie, serializeCookie } from './cookies.ts';
import { OidcError, type OidcClient } from './oidc.ts';
import { challenge, csrfToken, digest, isToken, newToken, sameSecret } from './tokens.ts';
import type { StaffAction, StaffSession, StaffStore } from './store.ts';
import { errorBody } from '../plugins/errors.ts';
import { registerModeration } from '../contributions/moderation-routes.ts';
import { registerPlaceDrafts, type PlaceDraftStore } from './place-drafts.ts';
import { registerAccessManagement, type StaffAccessManagementStore } from './access-management.ts';
import type { ModerationStore } from '../contributions/moderation-store.ts';

const SESSION_COOKIE = '242staff_session';
const BINDING_COOKIE = '242staff_binding';
const BINDING_PATH = '/staff/auth';
const CSRF_HEADER = 'x-242places-csrf';
const ATTEMPT_TTL_SECONDS = 10 * 60;
const UUID = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;
const ACTIONS: readonly StaffAction[] = ['review', 'publish'];

/** On HTTPS, the `__Host-` prefix forbids a sibling subdomain from setting a Domain cookie with the same name. */
function sessionName(secure: boolean): string {
  return secure ? `__Host-${SESSION_COOKIE}` : SESSION_COOKIE;
}

function bindingName(secure: boolean): string {
  return secure ? `__Host-${BINDING_COOKIE}` : BINDING_COOKIE;
}

export interface StaffRouteOptions {
  config: StaffAccessConfig;
  store: StaffStore;
  oidc: OidcClient;
  moderation?: ModerationStore;
  placeDrafts?: PlaceDraftStore;
  staffCatalog?: ReturnType<typeof postgresStaffCatalog>;
  accessManagement?: StaffAccessManagementStore;
  /**
   * The reference staff actions are checked against. Defaults to the public catalog of this
   * server; the editorial edition can be injected so a record withheld from public outputs
   * (#49) is still reviewable.
   */
  records?: GeographicCatalog;
}

interface StaffContext {
  session: StaffSession;
  /** The raw cookie value, needed only to derive the CSRF token. Never logged or stored. */
  token: string;
}

declare module 'fastify' {
  interface FastifyRequest { staff?: StaffContext }
}

function privateReply(reply: FastifyReply): FastifyReply {
  return reply.header('Cache-Control', 'no-store');
}

function fail(request: FastifyRequest, reply: FastifyReply, status: number, code: string, message: string): FastifyReply {
  return privateReply(reply).code(status).send(errorBody(request, code, message));
}

function rejectSignIn(
  request: FastifyRequest, reply: FastifyReply, origin: string,
  reason: 'cancelled' | 'retry' | 'denied' | 'unavailable', status: number, code: string, message: string,
): FastifyReply {
  if (request.headers.accept?.includes('text/html')) {
    return privateReply(reply).code(303).header('location', `${origin}/fr/admin/login?reason=${reason}`).send();
  }
  return fail(request, reply, status, code, message);
}

function sessionCookie(config: StaffAccessConfig, value: string, maxAge: number): string {
  return serializeCookie(sessionName(config.secureCookies), value, {
    path: '/', maxAge, secure: config.secureCookies, httpOnly: true, sameSite: 'Lax',
  });
}

function bindingCookie(config: StaffAccessConfig, value: string, maxAge: number): string {
  return serializeCookie(bindingName(config.secureCookies), value, {
    path: config.secureCookies ? '/' : BINDING_PATH,
    maxAge, secure: config.secureCookies, httpOnly: true, sameSite: 'Lax',
  });
}

/** One safe log line for a provider failure: its class name only, never a message, token or secret. */
function logProviderFailure(request: FastifyRequest, error: unknown): void {
  request.log.warn(
    { providerError: error instanceof OidcError ? error.providerError : 'unknown' },
    'Staff sign-in failed',
  );
}

/** A publisher may also review; only a publisher may publish. */
function allowed(action: StaffAction, roles: readonly string[]): boolean {
  return action === 'publish' ? roles.includes('publisher') : roles.includes('reviewer') || roles.includes('publisher');
}

type PreHandler = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

function makeAuthenticate(config: StaffAccessConfig, store: StaffStore): PreHandler {
  return async (request, reply) => {
    const token = readCookie(request.headers.cookie, sessionName(config.secureCookies));
    if (!token || !isToken(token)) {
      await fail(request, reply, 401, 'STAFF_AUTH_REQUIRED', 'Staff sign-in required');
      return;
    }
    const session = await store.findSession(digest(token));
    if (!session) {
      reply.header('set-cookie', sessionCookie(config, '', 0));
      await fail(request, reply, 401, 'STAFF_AUTH_REQUIRED', 'Staff sign-in required');
      return;
    }
    request.staff = { session, token };
  };
}

/** Same-origin and CSRF checks for every staff mutation, in addition to the session cookie's SameSite. */
function makeProtect(config: StaffAccessConfig): PreHandler {
  return async (request, reply) => {
    const context = request.staff;
    if (!context) return;
    if (request.headers.origin !== config.origin) {
      await fail(request, reply, 403, 'STAFF_ORIGIN', 'Request origin is not allowed');
      return;
    }
    if (!sameSecret(csrfToken(context.token), request.headers[CSRF_HEADER])) {
      await fail(request, reply, 403, 'STAFF_CSRF', 'Missing or invalid CSRF token');
    }
  };
}

async function reviewer(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!allowed('review', request.staff!.session.roles)) {
    await fail(request, reply, 403, 'STAFF_FORBIDDEN', 'Reviewer access required');
  }
}

function registerStartRoute(app: FastifyInstance, config: StaffAccessConfig, store: StaffStore, oidc: OidcClient): void {
  app.get('/staff/auth/start', { schema: { hide: true } }, async (request, reply) => {
    const state = newToken();
    const binding = newToken();
    const nonce = newToken();
    const verifier = newToken();
    await store.startSignIn({
      stateHash: digest(state), bindingHash: digest(binding), nonce, codeVerifier: verifier,
    }, ATTEMPT_TTL_SECONDS);
    let location: string;
    try {
      location = await oidc.authorizationUrl({ state, nonce, codeChallenge: challenge(verifier) });
    } catch (error) {
      logProviderFailure(request, error);
      return rejectSignIn(request, reply, config.origin, 'unavailable', 503,
        'STAFF_PROVIDER_UNAVAILABLE', 'Sign-in is temporarily unavailable');
    }
    return privateReply(reply).code(302)
      .header('set-cookie', bindingCookie(config, binding, ATTEMPT_TTL_SECONDS))
      .header('location', location).send();
  });
}

function registerCallbackRoute(
  app: FastifyInstance, config: StaffAccessConfig, store: StaffStore, oidc: OidcClient, returnPath: string,
): void {
  app.get('/staff/auth/callback', { schema: { hide: true } }, async (request, reply) => {
    const query = request.query as { code?: unknown; state?: unknown; iss?: unknown; error?: unknown };
    const clearBinding = bindingCookie(config, '', 0);
    privateReply(reply).header('set-cookie', clearBinding);
    if (query.error !== undefined) {
      const reason = query.error === 'access_denied' ? 'cancelled' : 'retry';
      return rejectSignIn(request, reply, config.origin, reason, 400, 'STAFF_SIGN_IN', 'Sign-in was not completed');
    }
    const code = typeof query.code === 'string' && query.code.length > 0 && query.code.length <= 2048 ? query.code : undefined;
    if (!code || !isToken(query.state) || (query.iss !== undefined && typeof query.iss !== 'string')) {
      return rejectSignIn(request, reply, config.origin, 'retry', 400, 'STAFF_SIGN_IN', 'Sign-in request is invalid');
    }
    const binding = readCookie(request.headers.cookie, bindingName(config.secureCookies));
    if (!binding || !isToken(binding)) {
      return rejectSignIn(request, reply, config.origin, 'retry', 400, 'STAFF_SIGN_IN', 'Sign-in request is invalid');
    }
    const attempt = await store.takeSignIn(digest(query.state), digest(binding));
    if (!attempt) {
      return rejectSignIn(request, reply, config.origin, 'retry', 400, 'STAFF_SIGN_IN', 'Sign-in expired or already used');
    }
    let claims;
    try {
      claims = await oidc.exchange({
        code, codeVerifier: attempt.codeVerifier, nonce: attempt.nonce, responseIssuer: query.iss,
      });
    } catch (error) {
      logProviderFailure(request, error);
      return rejectSignIn(request, reply, config.origin, 'retry', 401, 'STAFF_SIGN_IN', 'Sign-in could not be verified');
    }
    const member = await store.findMemberByEmail(claims.email);
    if (!member || !await store.bindSubject(member.memberId, claims.subject)) {
      return rejectSignIn(request, reply, config.origin, 'denied', 403, 'STAFF_FORBIDDEN', 'This account is not allowed');
    }
    const token = newToken();
    await store.openSession(member.memberId, digest(token), config.sessionTtlSeconds);
    return privateReply(reply).code(303)
      .header('set-cookie', [clearBinding, sessionCookie(config, token, config.sessionTtlSeconds)])
      .header('location', config.origin + returnPath).send();
  });
}

function registerSessionRoutes(
  app: FastifyInstance, config: StaffAccessConfig, store: StaffStore, authenticate: PreHandler, protect: PreHandler,
): void {
  app.get('/staff/session', { schema: { hide: true }, preHandler: authenticate }, async (request, reply) => {
    const { session, token } = request.staff!;
    return privateReply(reply).send({
      member: { id: session.memberId, email: session.email, roles: session.roles },
      csrfToken: csrfToken(token),
      expiresAt: session.expiresAt.toISOString(),
    });
  });

  app.post('/staff/auth/sign-out', { schema: { hide: true }, preHandler: [authenticate, protect] }, async (request, reply) => {
    await store.endSession(digest(request.staff!.token));
    return privateReply(reply).code(204)
      .header('set-cookie', sessionCookie(config, '', 0)).send();
  });
}

function registerActionRoute(
  app: FastifyInstance, records: GeographicCatalog, store: StaffStore, authenticate: PreHandler, protect: PreHandler,
): void {
  app.post('/staff/records/:resource/:id/:action', { schema: { hide: true }, preHandler: [authenticate, protect] },
    async (request, reply) => {
      const params = request.params as { resource?: string; id?: string; action?: string };
      const action = ACTIONS.find(value => value === params.action);
      if (!action) return fail(request, reply, 400, 'INVALID_ACTION', 'Unknown staff action');
      const resource = params.resource as ResourceName | undefined;
      if (!resource || !(RESOURCE_NAMES as readonly string[]).includes(resource)) {
        return fail(request, reply, 404, 'NOT_FOUND', 'Resource not found');
      }
      if (!params.id || !UUID.test(params.id) || !records.find(resource, params.id)) {
        return fail(request, reply, 404, 'NOT_FOUND', 'Resource not found');
      }
      if (!allowed(action, request.staff!.session.roles)) {
        return fail(request, reply, 403, 'STAFF_FORBIDDEN', 'This role cannot perform this action');
      }
      const record = await store.recordAction(request.staff!.session.memberId, action, resource, params.id);
      return privateReply(reply).code(201).send({
        id: record.id, action: record.action, resource: record.resource,
        targetId: record.targetId, createdAt: record.createdAt.toISOString(),
      });
    });
}

export function registerStaffRoutes(app: FastifyInstance, catalog: GeographicCatalog, options: StaffRouteOptions): void {
  const { config, store, oidc } = options;
  const records = options.records ?? catalog;
  const authenticate = makeAuthenticate(config, store);
  const protect = makeProtect(config);
  registerStartRoute(app, config, store, oidc);
  registerCallbackRoute(app, config, store, oidc, options.moderation ? '/fr/admin' : '/');
  if (options.staffCatalog) registerStaffCatalog(app, options.staffCatalog, authenticate, reviewer, protect);
  if (options.placeDrafts) registerPlaceDrafts(app, records, options.placeDrafts, { authenticate, reviewer, protect });
  if (options.accessManagement) registerAccessManagement(app, options.accessManagement, { authenticate, protect });
  if (options.moderation) registerModeration(app, records, options.moderation, { authenticate, reviewer, protect });
  registerSessionRoutes(app, config, store, authenticate, protect);
  registerActionRoute(app, records, store, authenticate, protect);
}

/**
 * Answers every staff path with 503 when the staff configuration is present but invalid.
 * The public API keeps serving, and the deployment log names the variable to fix.
 */
export function registerStaffUnavailable(app: FastifyInstance): void {
  const unavailable = async (request: FastifyRequest, reply: FastifyReply) =>
    reply.code(503).header('Cache-Control', 'no-store')
      .send(errorBody(request, 'STAFF_UNAVAILABLE', 'Staff access is not available'));
  for (const url of ['/staff', '/staff/*']) {
    app.all(url, { schema: { hide: true } }, unavailable);
  }
}
