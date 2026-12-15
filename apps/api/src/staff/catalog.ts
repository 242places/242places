import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import { errorBody } from '../plugins/errors.ts';
import type { Queryable } from './store.ts';

export const editorialKinds = ['country', 'department', 'commune', 'district', 'arrondissement',
  'urban-community', 'rural-community', 'neighborhood', 'village'] as const;
type CatalogRow = { id: string; name: string; kind: string; parent: string | null; total: number };

export function postgresStaffCatalog(db: Queryable) {
  return async (query: string, kind: string, page: number) => {
    const filter = `WHERE ($1 = '' OR strpos(lower(unit.name), lower($1)) > 0)
      AND ($2 = '' OR unit.kind = $2)`;
    const result = await db.query<CatalogRow>(`SELECT unit.id, unit.name, unit.kind, parent.name AS parent,
      count(*) OVER ()::int AS total FROM editorial.administrative_unit AS unit
      LEFT JOIN editorial.administrative_unit AS parent ON parent.id = unit.parent_id
      ${filter} ORDER BY lower(unit.name), unit.id LIMIT 12 OFFSET $3`, [query, kind, (page - 1) * 12]);
    const total = result.rows[0]?.total ?? (page > 1 ? (await db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM editorial.administrative_unit AS unit ${filter}`, [query, kind],
    )).rows[0]!.total : 0);
    return { items: result.rows.map(({ total: _total, ...row }) => row), total };
  };
}

export function registerStaffCatalog(app: FastifyInstance, list: ReturnType<typeof postgresStaffCatalog>,
  authenticate: preHandlerAsyncHookHandler, reviewer: preHandlerAsyncHookHandler) {
  app.get('/staff/catalog', { schema: { hide: true }, preHandler: [authenticate, reviewer] }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { q = '', kind = '', page = '1' } = request.query as { q?: unknown; kind?: unknown; page?: unknown };
    if (typeof q !== 'string' || q.length > 100 || (kind !== '' && !editorialKinds.some(value => value === kind)) ||
      typeof kind !== 'string' || typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) {
      return reply.code(400).send(errorBody(request, 'INVALID_FILTER', 'Invalid catalog filter'));
    }
    try {
      return await list(q.trim(), kind, Number(page));
    } catch {
      return reply.code(503).send(errorBody(request, 'STAFF_CATALOG_UNAVAILABLE', 'Please retry later'));
    }
  });
}
