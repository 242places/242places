import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { RESOURCE_NAMES, type GeographicCatalog } from '242places';
import { errorBody } from '../plugins/errors.ts';
import { uuid } from './input.ts';
import { reviewDecisions, reviewStatuses, type ModerationStore, type ReviewRequest } from './moderation-store.ts';

interface Guards {
  authenticate: preHandlerAsyncHookHandler;
  reviewer: preHandlerAsyncHookHandler;
  protect: preHandlerAsyncHookHandler;
}

function fail(request: FastifyRequest, reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send(errorBody(request, code, message));
}

function decisionInput(value: unknown): ReviewRequest | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 4) return;
  const data = value as Record<string, unknown>;
  const decision = reviewDecisions.find(item => item === data.decision);
  const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
  if (!decision || !reason || reason.length > 1000 || reason.includes('\0') ||
    typeof data.revision !== 'number' || !Number.isSafeInteger(data.revision) || data.revision < 1 ||
    data.revision > 2147483647 || typeof data.requestId !== 'string' || !uuid.test(data.requestId)) return;
  return { decision, reason, revision: data.revision, requestId: data.requestId };
}

export function registerModeration(
  app: FastifyInstance, catalog: GeographicCatalog, store: ModerationStore, guards: Guards,
): void {
  const privateResponse = async (_request: FastifyRequest, reply: FastifyReply) => { reply.header('Cache-Control', 'no-store'); };
  const read = { onRequest: privateResponse, schema: { hide: true }, preHandler: [guards.authenticate, guards.reviewer] };
  const name = (id?: string) => id
    ? RESOURCE_NAMES.map(resource => catalog.find(resource, id)).find(row => row !== undefined)?.name
    : undefined;
  const summary = ({ id, proposal, status, createdAt }: Awaited<ReturnType<ModerationStore['list']>>[number]) =>
    ({ id, title: proposal.title, type: proposal.type, status, createdAt: createdAt.toISOString() });
  const unavailable = (request: FastifyRequest, reply: FastifyReply) => {
    request.log.warn('Contribution moderation database unavailable');
    return fail(request, reply, 503, 'MODERATION_UNAVAILABLE', 'Please retry later');
  };

  app.get('/staff/contributions', read, async (request, reply) => {
    const { status = 'pending' } = request.query as { status?: unknown };
    const selected = reviewStatuses.find(value => value === status);
    if (!selected && status !== 'all') return fail(request, reply, 400, 'INVALID_STATUS', 'Invalid contribution status');
    try {
      return { items: (await store.list(selected ?? null)).map(summary) };
    } catch {
      return unavailable(request, reply);
    }
  });
  app.get('/staff/contributions/:id', read, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!uuid.test(id)) return fail(request, reply, 404, 'NOT_FOUND', 'Contribution not found');
    try {
      const row = await store.detail(id);
      if (!row) return fail(request, reply, 404, 'NOT_FOUND', 'Contribution not found');
      return { ...summary(row), revision: row.revision, description: row.proposal.description, source: row.proposal.source,
        parentLabel: name(row.proposal.parentId),
        comparison: [{ label: 'name', current: name(row.proposal.placeId), proposed: row.proposal.title }],
        history: row.history };
    } catch {
      return unavailable(request, reply);
    }
  });
  app.post('/staff/contributions/:id/decision', {
    ...read, bodyLimit: 8192, preHandler: [...read.preHandler, guards.protect],
  }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = decisionInput(request.body);
    if (!uuid.test(id) || !input) return fail(request, reply, 400, 'INVALID_DECISION', 'Invalid contribution or decision');
    try {
      switch (await store.decide(id, request.staff!.session.memberId, input)) {
        case 'accepted': return reply.code(204).send();
        case 'not-found': return fail(request, reply, 404, 'NOT_FOUND', 'Contribution not found');
        case 'forbidden': return fail(request, reply, 403, 'STAFF_FORBIDDEN', 'Reviewer access required');
        case 'conflict': return fail(request, reply, 409, 'MODERATION_CONFLICT', 'Reload the contribution before deciding');
        case 'invalid': return fail(request, reply, 400, 'INVALID_DECISION', 'Invalid decision');
      }
    } catch {
      return unavailable(request, reply);
    }
  });
}
