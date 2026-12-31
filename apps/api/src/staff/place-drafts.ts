import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import type { GeographicCatalog } from '242places';
import { contributionInput, idempotencyKey, type ContributionInput } from '../contributions/input.ts';
import { errorBody } from '../plugins/errors.ts';
import { ContributionPhotoTooLarge, InvalidContributionPhoto, PhotoProcessorBusy, photoInputs, photoSubmissionLimit, processContributionPhotos, type ContributionPhoto } from '../contributions/photos.ts';
import { editorialKinds } from './catalog.ts';
import { publishedPhotosById } from './catalogue-photos.ts';
import type { Queryable } from './store.ts';

type DraftResult =
  | { status: 'saved' | 'applied'; id: string }
  | { status: 'conflict' | 'forbidden' | 'invalid'; id: null };

export interface PlaceDraftStore {
  save(actor: string, requestId: string, proposal: ContributionInput, photos?: ContributionPhoto[], replacePending?: string): Promise<DraftResult>;
}

export function postgresPlaceDrafts(db: Queryable): PlaceDraftStore {
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  return {
    async save(actor, requestId, proposal, photos = [], replacePending = '') {
      const extra = proposal.secondaryCategories;
      if (extra?.length) {
        const {rows} = await db.query("SELECT code FROM editorial.poi_category WHERE code=ANY($1::text[])",[extra]);
        if (rows.length !== extra.length) return {status:'invalid',id:null};
      }
      const input = JSON.stringify(proposal);
      const variants = photos.flatMap((photo, index) => photo.variants.map(variant => ({
        slot: index + 1, size: variant.size, width: variant.width, height: variant.height,
        digest: photo.digest, image: variant.data.toString('base64'),
      })));
      const payload = photos.length ? JSON.stringify({ ...proposal, photos: photos.map(photo => photo.digest) }) : input;
      const poi = ['new-poi','edit-poi','withdraw-poi'].includes(proposal.type);
      const args = [actor, randomUUID(), digest('staff-place-draft:' + actor + ':' + requestId),
        digest(payload), randomBytes(32).toString('hex'), input, JSON.stringify(variants)];
      const { rows: [row] } = await db.query<DraftResult>(
        poi ? 'SELECT outcome AS status, draft_id AS id FROM editorial.submit_staff_poi($1,$2,$3,$4,$5,$6,$7,$8)'
            : 'SELECT outcome AS status, draft_id AS id FROM editorial.submit_staff_locality($1,$2,$3,$4,$5,$6,$7,$8)',
        [...args,replacePending],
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
    bodyLimit: photoSubmissionLimit,
    preHandler: [guards.authenticate, guards.reviewer, guards.protect],
  }, async (request, reply) => {
    const body = request.body;
    const fields = typeof body === 'object' && body !== null && !Array.isArray(body)
      ? body as Record<string, unknown> : {};
    const { requestId, parentId, title, description, source, placeKind, placeId, photos, photoPermission, removedPhotoIds } = fields;
    const key = idempotencyKey(requestId);
    const { type, category, poiId, baseRevision, location, address, observationDate, secondaryCategories } = fields;
    const edit = type === 'edit-poi' || type === 'withdraw-poi';
    const poi = edit || type === 'new-poi';
    const {replacePending} = fields;
    if (replacePending !== undefined && ((!edit && placeId === undefined) || typeof replacePending !== 'string' || !request.staff!.session.roles.includes('publisher')))
      return reply.code(403).send(errorBody(request,'STAFF_FORBIDDEN','Publisher access required'));
    if ((type !== undefined && !poi) || (poi && (placeKind !== undefined || placeId !== undefined || (type === 'withdraw-poi' && photos !== undefined))) ||
        (edit ? !idempotencyKey(poiId) || !Number.isSafeInteger(baseRevision) || Number(baseRevision) < 1 || Number(baseRevision) > 2147483647
              : poiId !== undefined || (baseRevision !== undefined && (placeId === undefined || !Number.isSafeInteger(baseRevision) || Number(baseRevision)<1 || Number(baseRevision)>2147483647)))) {
      return reply.code(400).send(errorBody(request, 'INVALID_PLACE_DRAFT', 'Invalid POI fields'));
    }
    const proposal = contributionInput({ category, location, address, observationDate, secondaryCategories, type: poi ? 'new-poi' : placeId === undefined ? 'new-place' : 'correction', permission: true, parentId, placeId, title, description, source }, catalog, true);
    if (Object.keys(fields).some(field => !['replacePending','type','category','location','address','observationDate','secondaryCategories','poiId','baseRevision','requestId','parentId','title','description','source','placeKind','placeId','photos','photoPermission','removedPhotoIds'].includes(field)) ||
      !key || !proposal || (photos !== undefined ? photoPermission !== true : photoPermission !== undefined) ||
      (placeId !== undefined && placeKind !== undefined) || (placeKind !== undefined && !editorialKinds.some(kind => kind !== 'country' && kind === placeKind))) {
      return reply.code(400).send(errorBody(request, 'INVALID_PLACE_DRAFT', 'A valid parent, title, description, source and request identifier are required'));
    }
    const removals = removedPhotoIds === undefined ? [] : removedPhotoIds;
    if (!Array.isArray(removals) || removals.length > 32 ||
      removals.some(id => typeof id !== 'string' || !/^[a-z0-9-]{1,96}$/.test(id)) ||
      new Set(removals).size !== removals.length || (removals.length > 0 && !proposal.placeId)) {
      return reply.code(400).send(errorBody(request, 'INVALID_PHOTO_REMOVAL', 'Invalid published photo selection'));
    }
    try {
      if (removals.length && (await publishedPhotosById(proposal.placeId!, removals)).length !== removals.length)
        return reply.code(400).send(errorBody(request, 'INVALID_PHOTO_REMOVAL', 'Invalid published photo selection'));
      const images = await processContributionPhotos(photoInputs(photos));
      const result = await store.save(request.staff!.session.memberId, key, { ...proposal,
        ...(edit ? { type, poiId: String(poiId), baseRevision: Number(baseRevision) } : {}),
        ...(placeId !== undefined && baseRevision !== undefined ? {baseRevision:Number(baseRevision)} : {}),
        ...(typeof placeKind === "string" ? { placeKind } : {}),
        ...(removals.length ? { removedPhotoIds: removals.sort() } : {}),
      }, images, replacePending);
      switch (result.status) {
        case 'applied': return reply.code(201).send({ id: result.id, applied: true });
        case 'saved': return reply.code(201).send({ id: result.id });
        case 'conflict': return reply.code(409).send(errorBody(request, 'PLACE_DRAFT_CONFLICT', 'Check the current record and pending changes'));
        case 'forbidden': return reply.code(403).send(errorBody(request, 'STAFF_FORBIDDEN', 'Reviewer access required'));
        case 'invalid': return reply.code(400).send(errorBody(request, 'INVALID_PLACE_DRAFT', 'Invalid place draft'));
      }
    } catch (error) {
      if (error instanceof InvalidContributionPhoto)
        return reply.code(400).send(errorBody(request, 'INVALID_CONTRIBUTION_PHOTO', 'Invalid photo files'));
      if (error instanceof ContributionPhotoTooLarge)
        return reply.code(413).send(errorBody(request, 'CONTRIBUTION_PHOTO_TOO_LARGE', 'Use up to 12 MiB per file and 24 MiB in total'));
      if (error instanceof PhotoProcessorBusy)
        return reply.code(503).send(errorBody(request, 'PHOTO_PROCESSOR_BUSY', 'Please retry later'));
      request.log.warn('Place draft database unavailable');
      return reply.code(503).send(errorBody(request, 'PLACE_DRAFTS_UNAVAILABLE', 'Please retry later'));
    }
  });
}
