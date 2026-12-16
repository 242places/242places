import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { editionCatalog, editionDigest, editionId, type GeographicCatalog, type PublishedEdition } from '242places';
import { errorBody } from './plugins/errors.ts';
import { sameSecret } from './staff/tokens.ts';

export interface PublishedSnapshot {
  id: string;
  sha256: string;
  payload: string;
  catalog: GeographicCatalog;
}
export interface EditionSource {
  current(): Promise<PublishedSnapshot>;
  get(id: string): Promise<PublishedSnapshot | undefined>;
}

declare module 'fastify' {
  interface FastifyRequest {
    published?: PublishedSnapshot;
  }
}

export function postgresEditions(pool: Pick<Pool, 'query'>): EditionSource {
  const cache = new Map<string, PublishedSnapshot>();
  async function get(id: string) {
    const known = cache.get(id);
    if (known) return known;
    const { rows: [row] } = await pool.query<{ id: string; sha256: string; payload: string }>(
      'SELECT id,sha256,payload FROM published.edition WHERE id=$1', [id],
    );
    if (!row) return;
    const parsed = JSON.parse(row.payload) as PublishedEdition;
    if (editionDigest(row.payload) !== row.sha256 || parsed.metadata.datasetVersion !== id) {
      throw new Error('The published edition is inconsistent');
    }
    const snapshot = { ...row, catalog: editionCatalog(parsed) };
    if (cache.size >= 4) cache.delete(cache.keys().next().value!);
    cache.set(id, snapshot);
    return snapshot;
  }
  async function current() {
    const { rows: [pointer] } = await pool.query<{ edition_id: string | null }>(
      'SELECT edition_id FROM published.edition_pointer WHERE singleton',
    );
    const snapshot = pointer?.edition_id ? await get(pointer.edition_id) : undefined;
    if (!snapshot) throw new Error('There is no active public edition');
    return snapshot;
  }
  return { get, current };
}

export function registerPublishedReads(app: FastifyInstance, source: EditionSource, internalToken?: string): void {
  app.addHook('preHandler', async (request, reply) => {
    const path = request.url.split('?')[0]!;
    const reads = request.method === 'GET' || request.method === 'HEAD';
    const publicCatalog = path.startsWith('/v1/') && !path.startsWith('/v1/editions/') && reads;
    const docsExample = path.startsWith('/docs/') && path.endsWith('/openapi.json') && reads;
    const intake = request.method === 'POST' && path === '/v1/contributions';
    if (!publicCatalog && !docsExample && !intake) return;
    try {
      request.published = await source.current();
      reply.header('X-242Places-Edition', request.published.id);
      if (publicCatalog) reply.header('Cache-Control', 'public, max-age=0, must-revalidate');
    } catch {
      return reply.code(503).header('Cache-Control', 'no-store')
        .send(errorBody(request, 'EDITION_UNAVAILABLE', 'The public edition is temporarily unavailable'));
    }
  });
  app.get('/v1/edition', { schema: { hide: true } }, async (request, reply) => {
    const current = request.published!;
    return reply.header('Cache-Control', 'no-store').header('X-Content-SHA256', current.sha256)
      .type('application/json; charset=utf-8').send(current.payload);
  });
  if (internalToken && /^[a-f\d]{64}$/i.test(internalToken)) {
    app.get('/internal/edition', { schema: { hide: true }, config: { rateLimit: false } }, async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      if (!sameSecret('Bearer ' + internalToken, request.headers.authorization)) {
        return reply.code(401).send(errorBody(request, 'UNAUTHORIZED', 'Internal edition credentials required'));
      }
      try {
        const current = await source.current();
        const etag = `"${current.sha256}"`;
        reply.header('X-242Places-Edition', current.id).header('X-Content-SHA256', current.sha256).header('ETag', etag);
        if (request.headers['if-none-match'] === etag) return reply.code(304).send();
        return reply.type('application/json; charset=utf-8').send(current.payload);
      } catch {
        return reply.code(503).send(errorBody(request, 'EDITION_UNAVAILABLE', 'The public edition is temporarily unavailable'));
      }
    });
  }
  app.get<{ Params: { id: string } }>('/v1/editions/:id', { schema: { hide: true } }, async (request, reply) => {
    try {
      const id = request.params.id;
      const edition = editionId.test(id) ? await source.get(id) : undefined;
      if (!edition) return reply.code(404).send(errorBody(request, 'NOT_FOUND', 'Edition not found'));
      return reply.header('Cache-Control', 'public, max-age=31536000, immutable')
        .header('X-242Places-Edition', edition.id).header('X-Content-SHA256', edition.sha256)
        .header('Content-Disposition', 'attachment; filename="' + edition.id + '.json"')
        .type('application/json; charset=utf-8').send(edition.payload);
    } catch {
      return reply.code(503).header('Cache-Control', 'no-store')
        .send(errorBody(request, 'EDITION_UNAVAILABLE', 'The public edition is temporarily unavailable'));
    }
  });
}
