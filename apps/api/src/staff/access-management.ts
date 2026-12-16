import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { errorBody } from '../plugins/errors.ts';
import type { Queryable, StaffRole } from './store.ts';

type ManagedRole = Exclude<StaffRole, 'access-admin'>;
export interface StaffAccessMember {
  id: string;
  email: string;
  roles: StaffRole[];
  revokedAt: Date | null;
}

type ChangeResult = 'accepted' | 'invalid' | 'forbidden' | 'protected' | 'not-found';
export interface StaffAccessManagementStore {
  list(actor: string): Promise<StaffAccessMember[]>;
  grant(actor: string, email: string, roles: ManagedRole[]): Promise<ChangeResult>;
  setRevoked(actor: string, id: string, revoked: boolean): Promise<ChangeResult>;
}

export function postgresStaffAccess(db: Queryable): StaffAccessManagementStore {
  async function change(values: unknown[]) {
    const { rows } = await db.query<{ result: ChangeResult }>(
      'SELECT editorial.change_staff_access($1, $2, $3::text[], $4, $5) AS result', values,
    );
    return rows[0]!.result;
  }
  return {
    async list(actor) {
      const { rows } = await db.query<StaffAccessMember>(
        'SELECT id, email, roles, revoked_at AS "revokedAt" FROM editorial.list_staff_access($1)', [actor],
      );
      return rows;
    },
    grant: (actor, email, roles) => change([actor, email, roles, null, null]),
    setRevoked: (actor, id, revoked) => change([actor, null, null, id, revoked]),
  };
}

const uuid = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;
const emailPattern = /^[^@\s]+@[^@\s]+$/u;
const managedRole = (role: unknown): role is ManagedRole => role === 'reviewer' || role === 'publisher';
function fields(value: unknown, count: number): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== count) return;
  return value as Record<string, unknown>;
}

function fail(request: FastifyRequest, reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send(errorBody(request, code, message));
}

function mutationResult(request: FastifyRequest, reply: FastifyReply, result: ChangeResult) {
  switch (result) {
    case 'accepted': return reply.code(204).send();
    case 'invalid': return fail(request, reply, 400, 'STAFF_ACCESS_INVALID', 'Invalid staff access change');
    case 'forbidden': return fail(request, reply, 403, 'STAFF_ACCESS_FORBIDDEN', 'Access administrator role required');
    case 'protected': return fail(request, reply, 403, 'STAFF_ACCESS_PROTECTED', 'This account is managed by migration administrators');
    case 'not-found': return fail(request, reply, 404, 'STAFF_ACCESS_NOT_FOUND', 'Staff account not found');
  }
}

export function registerAccessManagement(
  app: FastifyInstance, store: StaffAccessManagementStore,
  { authenticate, protect }: { authenticate: preHandlerAsyncHookHandler; protect: preHandlerAsyncHookHandler },
): void {
  async function privateResponse(_request: FastifyRequest, reply: FastifyReply): Promise<void> {
    reply.header('Cache-Control', 'no-store');
  }
  async function accessAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (!request.staff?.session.roles.includes('access-admin')) {
      await fail(request, reply, 403, 'STAFF_ACCESS_FORBIDDEN', 'Access administrator role required');
    }
  }
  const read = { onRequest: privateResponse, schema: { hide: true }, preHandler: [authenticate, accessAdmin] };
  const write = { ...read, preHandler: [...read.preHandler, protect], bodyLimit: 2048 };
  const unavailable = (request: FastifyRequest, reply: FastifyReply) => {
    request.log.warn('Staff access management unavailable');
    return fail(request, reply, 503, 'STAFF_ACCESS_UNAVAILABLE', 'Please retry later');
  };

  app.get('/staff/access', read, async (request, reply) => {
    try {
      const members = await store.list(request.staff!.session.memberId);
      if (!members.length) return fail(request, reply, 403, 'STAFF_ACCESS_FORBIDDEN', 'Access administrator role required');
      return { members };
    } catch {
      return unavailable(request, reply);
    }
  });

  app.post('/staff/access', write, async (request, reply) => {
    const data = fields(request.body, 2);
    const email = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
    const roles = data?.roles;
    if (!email || email.length > 254 || !emailPattern.test(email) ||
        !Array.isArray(roles) || !roles.length || roles.length > 2 || !roles.every(managedRole)) {
      return mutationResult(request, reply, 'invalid');
    }
    try {
      return mutationResult(request, reply, await store.grant(request.staff!.session.memberId, email, roles));
    } catch {
      return unavailable(request, reply);
    }
  });

  app.patch<{ Params: { id: string } }>('/staff/access/:id', write, async (request, reply) => {
    const data = fields(request.body, 1);
    if (!uuid.test(request.params.id) || typeof data?.revoked !== 'boolean') {
      return mutationResult(request, reply, 'invalid');
    }
    try {
      return mutationResult(request, reply, await store.setRevoked(request.staff!.session.memberId, request.params.id, data.revoked));
    } catch {
      return unavailable(request, reply);
    }
  });
}
