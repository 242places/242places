import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import type { GeographicCatalog } from '242places';
import { contributionInput, idempotencyKey, type ContributionInput } from '../contributions/input.ts';
import { errorBody } from '../plugins/errors.ts';
import { editorialKinds } from './catalog.ts';
import type { Queryable } from './store.ts';

type DraftResult =
  | { status: 'saved'; id: string }
  | { status: 'conflict' | 'forbidden' | 'invalid'; id: null };

export interface PlaceDraftStore {
  save(actor: string, requestId: string, proposal: ContributionInput): Promise<DraftResult>;
}

export function postgresPlaceDrafts(db: Queryable): PlaceDraftStore {
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  return {
    async save(actor, requestId, proposal) {
      const input = JSON.stringify(proposal);
      const { rows: [row] } = await db.query<DraftResult>(
        'SELECT outcome AS status, draft_id AS id FROM editorial.create_staff_place_draft($1, $2, $3, $4, $5, $6)',
        [actor, randomUUID(), digest('staff-place-draft:' + actor + ':' + requestId),
          digest(input), randomBytes(32).toString('hex'), input],
      );
      if (!row) throw new Error('Place draft result unavailable');
      return row;
    },
  };
}

interface Guards {
  authenticate: preHandlerAsyncHookHandler;
  reviewer: preHandlerAsyncHookHandler;
  protect: preHandlerAsyncHookHandler;
}

export function registerPlaceDrafts(app: FastifyInstance, catalog: GeographicCatalog, store: PlaceDraftStore, guards: Guards): void {
  app.post('/staff/places/drafts', {
    onRequest: async (_request, reply) => { reply.header('Cache-Control', 'no-store'); },
    schema: { hide: true },
    bodyLimit: 16384,
    preHandler: [guards.authenticate, guards.reviewer, guards.protect],
  }, async (request, reply) => {
    const body = request.body;
    const fields = typeof body === 'object' && body !== null && !Array.isArray(body)
      ? body as Record<string, unknown> : {};
    const { requestId, parentId, title, description, source, placeKind } = fields;
    const key = idempotencyKey(requestId);
    const proposal = contributionInput({ type: 'new-place', permission: true, parentId, title, description, source }, catalog);
    if (Object.keys(fields).some(field => !['requestId','parentId','title','description','source','placeKind'].includes(field)) ||
      !key || !proposal || (placeKind !== undefined && !editorialKinds.some(kind => kind !== 'country' && kind === placeKind))) {
      return reply.code(400).send(errorBody(request, 'INVALID_PLACE_DRAFT', 'A valid parent, title, description, source and request identifier are required'));
    }
    try {
      const result = await store.save(request.staff!.session.memberId, key, { ...proposal, ...(typeof placeKind === "string" ? { placeKind } : {}) });
      switch (result.status) {
        case 'saved': return reply.code(201).send({ id: result.id });
        case 'conflict': return reply.code(409).send(errorBody(request, 'PLACE_DRAFT_CONFLICT', 'Use a new request identifier for a different place draft'));
        case 'forbidden': return reply.code(403).send(errorBody(request, 'STAFF_FORBIDDEN', 'Reviewer access required'));
        case 'invalid': return reply.code(400).send(errorBody(request, 'INVALID_PLACE_DRAFT', 'Invalid place draft'));
      }
    } catch {
      request.log.warn('Place draft database unavailable');
      return reply.code(503).send(errorBody(request, 'PLACE_DRAFTS_UNAVAILABLE', 'Please retry later'));
    }
  });
}
