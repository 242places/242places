import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { RESOURCE_NAMES, type GeographicCatalog } from '242places';
import { errorBody } from '../plugins/errors.ts';
import { uuid } from './input.ts';
import { publishedPhotosById } from '../staff/catalogue-photos.ts';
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
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key=>!['decision','reason','requestId','revision'].includes(key))) return;
  const data = value as Record<string, unknown>;
  const decision = reviewDecisions.find(item => item === data.decision);
  const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
  if (!decision || (data.reason !== undefined && typeof data.reason !== 'string') || (decision !== 'approve' && !reason) || reason.length > 1000 || reason.includes('\0') ||
    typeof data.revision !== 'number' || !Number.isSafeInteger(data.revision) || data.revision < 1 ||
    data.revision > 2147483647 || typeof data.requestId !== 'string' || !uuid.test(data.requestId)) return;
  return { decision, reason, revision: data.revision, requestId: data.requestId };
}

export function registerModeration(
  app: FastifyInstance, catalog: GeographicCatalog, store: ModerationStore, guards: Guards,
): void {
  const privateResponse = async (_request: FastifyRequest, reply: FastifyReply) => { reply.header('Cache-Control', 'no-store'); };
  const read = { onRequest: privateResponse, schema: { hide: true }, preHandler: [guards.authenticate, guards.reviewer] };
  const publicName = (id?: string) => id
    ? RESOURCE_NAMES.map(resource => catalog.find(resource, id)).find(row => row !== undefined)?.name
    : undefined;
  const summary = ({ id, proposal, status, createdAt, photoStatus }: Awaited<ReturnType<ModerationStore['list']>>['rows'][number] | NonNullable<Awaited<ReturnType<ModerationStore['detail']>>>) =>
    ({ id, title: proposal.title, type: proposal.type, status, createdAt: createdAt.toISOString(),
      ...(photoStatus !== 'ready' && { photoStatus }) });
  const unavailable = (request: FastifyRequest, reply: FastifyReply) => {
    request.log.warn('Contribution moderation database unavailable');
    return fail(request, reply, 503, 'MODERATION_UNAVAILABLE', 'Please retry later');
  };

  app.get('/staff/contributions', read, async (request, reply) => {
    const { status = 'pending', q = '', page } = request.query as { status?: unknown; q?: unknown; page?: unknown };
    const selected = reviewStatuses.find(value => value === status);
    if (!selected && status !== 'all' && status !== 'resolved') return fail(request, reply, 400, 'INVALID_STATUS', 'Invalid contribution status');
    if (typeof q !== 'string' || q.length > 100 ||
      (page !== undefined && (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page))))
      return fail(request, reply, 400, 'INVALID_FILTER', 'Invalid page or search');
    try {
      const pageSize = 12;
      const number = Number(page ?? 1);
      const { rows, total } = await store.list(status === 'resolved' ? 'resolved' : selected ?? null, q.trim(),
        page === undefined ? 100 : pageSize, (number - 1) * pageSize);
      return { items: rows.map(row => ({ ...summary(row), photoSlots: row.photoSlots })), total };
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
      const name = (id?: string) => id ? row.localityNames?.[id] ?? publicName(id) : undefined;
      const { placeId, removedPhotoIds } = row.proposal;
      const removedPhotos = placeId && removedPhotoIds?.length ? await publishedPhotosById(placeId, removedPhotoIds) : undefined;
      return { ...summary(row), revision: row.revision,
        ownSubmission: row.author === request.staff!.session.memberId &&
          !request.staff!.session.roles.includes('publisher'), description: row.proposal.description, source: row.proposal.source,
        parentLabel: name(row.proposal.parentId), location: row.proposal.location, address:row.proposal.address,
        observationDate:row.proposal.observationDate, secondaryCategories:row.proposal.secondaryCategories,
        comparison: row.proposal.type === 'photos' ? [] : [{ label: 'name', current: name(row.proposal.placeId), proposed: row.proposal.title }],
        placeKind: row.proposal.placeKind, category: row.proposal.category, poiId: row.proposal.poiId, baseRevision: row.proposal.baseRevision,
        history: row.history, photos: row.photos, removedPhotoIds, removedPhotos };
    } catch {
      return unavailable(request, reply);
    }
  });
  app.get('/staff/contributions/:id/photos/:slot', read, async (request, reply) => {
    const { id, slot } = request.params as { id: string; slot: string };
    if (!uuid.test(id) || !/^[1-3]$/.test(slot)) return fail(request, reply, 404, 'NOT_FOUND', 'Photo not found');
    try {
      const image = await store.photo(id, Number(slot));
      if (!image) return fail(request, reply, 404, 'NOT_FOUND', 'Photo not found');
      return reply.type('image/webp').header('X-Content-Type-Options', 'nosniff').send(image);
    } catch {
      return unavailable(request, reply);
    }
  });
  app.post('/staff/contributions/:id/photos/:slot', {
    ...read, bodyLimit: 512, preHandler: [...read.preHandler, guards.protect],
  }, async (request, reply) => {
    const { id, slot } = request.params as { id: string; slot: string };
    const { removed, revision } = (request.body ?? {}) as { removed?: unknown; revision?: unknown };
    if (!uuid.test(id) || !/^[1-3]$/.test(slot) || typeof removed !== 'boolean' ||
      typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 || revision >= 2147483647)
      return fail(request, reply, 400, 'INVALID_PHOTO_ACTION', 'Invalid photo or revision');
    try {
      switch (await store.setPhotoRemoved(id, request.staff!.session.memberId, Number(slot), removed, revision)) {
        case 'accepted': return reply.code(204).send();
        case 'forbidden': return fail(request, reply, 403, 'STAFF_FORBIDDEN', 'Reviewer access required');
        case 'not-found': return fail(request, reply, 404, 'NOT_FOUND', 'Photo not found');
        case 'conflict': return fail(request, reply, 409, 'MODERATION_CONFLICT', 'Reload the contribution');
        case 'invalid': return fail(request, reply, 400, 'INVALID_PHOTO_ACTION', 'Invalid photo action');
      }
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
        case 'category-missing': return fail(request, reply, 409, 'POI_CATEGORY_MISSING', 'A proposed category no longer exists');
        case 'photos-not-ready': return fail(request, reply, 409, 'CONTRIBUTION_PHOTOS_NOT_READY', 'The photos are not ready for approval');
        case 'invalid': return fail(request, reply, 400, 'INVALID_DECISION', 'Invalid decision');
      }
    } catch {
      return unavailable(request, reply);
    }
  });
}
