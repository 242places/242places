import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { GeographicCatalog } from '242places';
import { errorBody } from '../plugins/errors.ts';
import { contributionInput, idempotencyKey, statusInput } from './input.ts';
import { ContributionPhotoTooLarge, InvalidContributionPhoto, photoDigest, photoInputs, photoSubmissionLimit } from './photos.ts';
import { PhotoQueueFull } from './store.ts';
import type { ContributionStore } from './store.ts';

const receiptLifetime = 90 * 24 * 60 * 60 * 1000;

export interface ContributionOptions {
  store: ContributionStore;
  receiptSecret: string;
  now?: () => Date;
}

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function unavailable(request: FastifyRequest, reply: FastifyReply) {
  request.log.warn('Contribution database unavailable');
  return reply.code(503).send(errorBody(request, 'CONTRIBUTIONS_UNAVAILABLE', 'Please retry later'));
}

export function registerContributions(app: FastifyInstance, catalog: GeographicCatalog, options: ContributionOptions): void {
  const { store, receiptSecret, now = () => new Date() } = options;
  const privateResponse = async (_request: FastifyRequest, reply: FastifyReply) => { reply.header('Cache-Control', 'no-store'); };
  const activeUploads = new Set<FastifyRequest>();
  const releaseUpload = async (request: FastifyRequest) => { activeUploads.delete(request); };

  app.post('/v1/contributions', {
    onRequest: async (request, reply) => {
      await privateResponse(request, reply);
      if (!request.headers['transfer-encoding'] && Number(request.headers['content-length']) <= 256 * 1024) return;
      if (activeUploads.size >= 3) {
        return reply.code(503).header('Retry-After', '30')
          .send(errorBody(request, 'PHOTO_PROCESSOR_BUSY', 'Please retry later'));
      }
      activeUploads.add(request);
    },
    onResponse: releaseUpload, onRequestAbort: releaseUpload, onTimeout: releaseUpload, bodyLimit: photoSubmissionLimit,
    schema: { hide: true }, config: { rateLimit: { max: 8, timeWindow: '1 minute' } } },
  async (request, reply) => {
    const key = idempotencyKey(request.headers['idempotency-key']);
    const body = request.body;
    const { photos, photoPermission, ...proposal } = body !== null && typeof body === 'object' && !Array.isArray(body)
      ? body as Record<string, unknown> : {};
    const input = contributionInput(proposal, request.published?.catalog ?? catalog);
    if (!key || !input || (input.type === 'photos' && photos === undefined) ||
        (photos !== undefined ? photoPermission !== true : photoPermission !== undefined)) return reply.code(400)
      .send(errorBody(request, 'INVALID_CONTRIBUTION', 'A valid proposal and idempotency key are required'));

    const trackingToken = createHmac('sha256', receiptSecret).update('contribution-receipt-v1:').update(key).digest('base64url');
    const trackingDigest = digest(trackingToken);

    const time = now();
    try {
      const rawPhotos = photoInputs(photos);
      const contents = input.type === 'photos'
        ? { type: input.type, placeId: input.placeId, permission: input.permission }
        : input;
      const payloadDigest = digest(JSON.stringify(rawPhotos.length
        ? { ...contents, photos: rawPhotos.map(photoDigest) } : contents));
      const record = await store.save({
        id: randomUUID(), input, uploads: rawPhotos, requestDigest: digest(key), payloadDigest, trackingDigest,
        expiresAt: new Date(time.getTime() + receiptLifetime),
      });
      if (record.payloadDigest !== payloadDigest || record.trackingDigest !== trackingDigest || record.expiresAt <= time) {
        return reply.code(409).send(errorBody(request, 'CONTRIBUTION_CONFLICT', 'Submit again with a new key'));
      }
      return reply.code(201).send({ id: record.id, trackingToken });
    } catch (error) {
      if (error instanceof InvalidContributionPhoto)
        return reply.code(400).send(errorBody(request, 'INVALID_CONTRIBUTION_PHOTO', 'Use one to three still JPEG, PNG or WebP images'));
      if (error instanceof ContributionPhotoTooLarge)
        return reply.code(413).send(errorBody(request, 'CONTRIBUTION_PHOTO_TOO_LARGE', 'Use up to 12 MiB per file and 24 MiB in total'));
      if (error instanceof PhotoQueueFull)
        return reply.code(503).header('Retry-After', '30').send(errorBody(request, 'PHOTO_PROCESSOR_BUSY', 'Please retry later'));
      return unavailable(request, reply);
    }
  });

  app.post('/v1/contributions/status', { onRequest: privateResponse, bodyLimit: 512,
    schema: { hide: true }, config: { rateLimit: { max: 15, timeWindow: '1 minute' } } },
  async (request, reply) => {
    const input = statusInput(request.body);
    if (!input || (request.url.includes('?'))) return reply.code(400)
      .send(errorBody(request, 'INVALID_RECEIPT', 'A receipt is required in the request body'));
    try {
      const status = await store.status(input.id, digest(input.trackingToken), now());
      if (!status) return reply.code(404).send(errorBody(request, 'RECEIPT_NOT_FOUND', 'Receipt not found'));
      return status;
    } catch {
      return unavailable(request, reply);
    }
  });
}
