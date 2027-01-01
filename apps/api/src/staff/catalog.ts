import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import { uuid } from '../contributions/input.ts';
import { errorBody } from '../plugins/errors.ts';
import type { Queryable } from './store.ts';

export const editorialKinds = ['country', 'department', 'commune', 'district', 'arrondissement',
  'urban-community', 'rural-community', 'neighborhood', 'village'] as const;
type CatalogRow = { id: string; name: string; kind: string; parent: string | null; archived: boolean; total: number };

export function postgresStaffCatalog(db: Queryable) {
  async function list(query: string, kind: string, page: number, status = "all") {
    const filter = `WHERE ($1 = '' OR strpos(lower(unit.name), lower($1)) > 0)
      AND ($2 = '' OR unit.kind = $2)
      AND ($3 = 'all' OR (unit.archived_at IS NOT NULL) = ($3 = 'archived'))`;
    const result = await db.query<CatalogRow>(`SELECT unit.id, unit.name, unit.kind, unit.staff_revision AS revision,
      unit.staff_description AS description,
      (SELECT string_agg(c.id::text||':'||c.revision,',' ORDER BY c.id)
       FROM editorial.contribution c WHERE c.staff_author_id IS NOT NULL AND c.status IN ('pending','changes-requested')
       AND c.proposal->>'type'='correction' AND c.proposal->>'placeId'=unit.id::text) AS pending,
      parent.name AS parent, (unit.archived_at IS NOT NULL) AS archived,
      count(*) OVER ()::int AS total FROM editorial.administrative_unit AS unit
      LEFT JOIN editorial.administrative_unit AS parent ON parent.id = unit.parent_id
      ${filter} ORDER BY lower(unit.name), unit.id LIMIT 12 OFFSET $4`, [query, kind, status, (page - 1) * 12]);
    const total = result.rows[0]?.total ?? (page > 1 ? (await db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM editorial.administrative_unit AS unit ${filter}`, [query, kind, status],
    )).rows[0]!.total : 0);
    return { items: result.rows.map(({ total: _total, ...row }) => row), total };
  }
  async function source(id: string) {
    return (await db.query<{ source: string | null }>(`
      SELECT coalesce(unit.staff_source,proof.source) AS source FROM editorial.administrative_unit AS unit
      LEFT JOIN LATERAL (
        SELECT coalesce(nullif(s.detail->>'url', ''), nullif(s.detail->>'name', ''), s.id) AS source
        FROM editorial.administrative_evidence AS e
        JOIN editorial.reference_source AS s ON (s.dataset_version, s.id) = (e.dataset_version, e.source_id)
        JOIN editorial.reference_import AS i ON i.dataset_version = e.dataset_version
        WHERE e.unit_id = unit.id
        ORDER BY i.imported_at DESC, e.dataset_version, e.ordinal LIMIT 1
      ) AS proof ON true WHERE unit.id = $1`, [id])).rows[0];
  }
  async function setArchived(actor: string, id: string, archived: boolean) {
    return (await db.query<{ result: string }>(
      'SELECT editorial.set_catalogue_archive($1,$2,$3) AS result', [actor, id, archived],
    )).rows[0]!.result;
  }
  async function categories() {
    return (await db.query<{code:string; fr:string; en:string}>(
      'SELECT code,label_fr AS fr,label_en AS en FROM editorial.poi_category ORDER BY code', [])).rows;
  }
  async function addCategory(actor: string, code: string, fr: string, en: string) {
    return (await db.query<{result:string}>('SELECT editorial.add_poi_category($1,$2,$3,$4) AS result',
      [actor, code, fr, en])).rows[0]!.result;
  }
  async function renameCategory(actor:string, code:string, locale:string, name:string) {
    return (await db.query<{result:string}>('SELECT editorial.rename_poi_category($1,$2,$3,$4) AS result',
      [actor,code,locale,name])).rows[0]!.result;
  }
  async function deleteCategory(actor:string, code:string) {
    return (await db.query<{result:string}>('SELECT editorial.delete_poi_category($1,$2) AS result',
      [actor,code])).rows[0]!.result;
  }
  async function pois(query: string,page: number) {
    const {rows} = await db.query<{total:number}>(`
      SELECT p.id,p.name,p.revision,p.primary_category_code AS category,p.address,
        (SELECT string_agg(change.id::text||':'||change.revision,',' ORDER BY change.id)
          FROM editorial.contribution change WHERE change.status IN ('pending','changes-requested')
            AND change.proposal->>'type' IN ('edit-poi','withdraw-poi') AND change.proposal->>'poiId'=p.id::text) AS pending,
        ARRAY(SELECT json_build_object('id',ph.contribution_id,'slot',ph.slot)
          FROM editorial.poi_revision rev JOIN editorial.contribution_photo ph ON ph.contribution_id=rev.contribution_id
          WHERE rev.poi_id=p.id AND ph.size=384 AND ph.removed_at IS NULL
          ORDER BY rev.revision DESC,ph.slot) AS photos,
        parent.id AS "parentId",parent.name AS parent,c.proposal->>'description' AS description,
        coalesce(nullif(c.proposal->>'source','staff-entry:no-external-source'),'') AS source,c.proposal->>'observationDate' AS "observationDate",
        ARRAY(SELECT category_code FROM editorial.poi_secondary_category WHERE poi_id=p.id ORDER BY category_code) AS "secondaryCategories",
        (SELECT json_build_object('latitude',public.ST_Y(point),'longitude',public.ST_X(point),'role',role)
         FROM editorial.geographic_observation WHERE poi_id=p.id AND is_current AND point IS NOT NULL
         ORDER BY role='entrance' DESC,id LIMIT 1) AS location, count(*) OVER()::int AS total
      FROM editorial.point_of_interest p JOIN editorial.administrative_unit parent ON parent.id=p.administrative_id
      JOIN editorial.poi_revision r ON r.poi_id=p.id AND r.revision=p.revision
      JOIN editorial.contribution c ON c.id=r.contribution_id
      WHERE p.withdrawn_at IS NULL AND p.status='approved' AND parent.archived_at IS NULL
        AND strpos(lower(p.name || ' ' || parent.name),lower($1))>0
      ORDER BY lower(p.name),p.id LIMIT 12 OFFSET $2`,[query,(page-1)*12]);
    return {items:rows.map(({total:_,...row})=>row),total:rows[0]?.total ?? 0};
  }
  return { list, source, setArchived, categories, addCategory, renameCategory, deleteCategory, pois };
}

export function registerStaffCatalog(app: FastifyInstance, store: ReturnType<typeof postgresStaffCatalog>,
  authenticate: preHandlerAsyncHookHandler, reviewer: preHandlerAsyncHookHandler, protect: preHandlerAsyncHookHandler) {
  app.get('/staff/pois', {schema:{hide:true},preHandler:[authenticate,reviewer]}, async(request,reply) => {
    reply.header('Cache-Control','no-store');
    const {q='',page='1'} = request.query as {q?:unknown; page?:unknown};
    if (typeof q!=='string' || q.length>100 || typeof page!=='string' || !/^[1-9]\d{0,5}$/.test(page))
      return reply.code(400).send(errorBody(request,'INVALID_FILTER','Invalid place filter'));
    return store.pois(q.trim(),Number(page));
  });
  app.get('/staff/poi-categories', { schema: { hide: true }, preHandler: [authenticate, reviewer] }, async (_, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { items: await store.categories() };
  });
  app.post('/staff/poi-categories', { schema: { hide: true }, bodyLimit: 2048, preHandler: [authenticate, protect] }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const actor = request.staff!.session;
    if (!actor.roles.includes('publisher'))
      return reply.code(403).send(errorBody(request, 'STAFF_FORBIDDEN', 'Publisher access required'));
    const {code, name, fr = name, en = name} = (request.body ?? {}) as Record<string,unknown>;
    if (typeof code !== 'string' || typeof fr !== 'string' || typeof en !== 'string' ||
        !fr.trim() || !en.trim() || Math.max(fr.length,en.length)>100 || code.length>64 || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(code))
      return reply.code(400).send(errorBody(request, 'INVALID_CATEGORY', 'Invalid category'));
    const result = await store.addCategory(actor.memberId, code, fr.trim(), en.trim());
    if (result === 'created') return reply.code(201).send({code, fr:fr.trim(), en:en.trim()});
    return reply.code(result === 'forbidden' ? 403 : result === 'conflict' ? 409 : 400)
      .send(errorBody(request, result, 'Category could not be added'));
  });
  app.route({
    method: ['PATCH','DELETE'], url: '/staff/poi-categories/:code',
    schema: { hide: true }, bodyLimit: 2048, preHandler: [authenticate, protect],
    async handler(request,reply) {
      reply.header('Cache-Control','no-store');
      const actor = request.staff!.session;
      if (!actor.roles.includes('publisher'))
        return reply.code(403).send(errorBody(request,'STAFF_FORBIDDEN','Publisher access required'));
      const {code} = request.params as {code:string};
      const {locale,name} = (request.body ?? {}) as Record<string,unknown>;
      let result;
      if (request.method === 'DELETE') result = await store.deleteCategory(actor.memberId,code);
      else {
        if ((locale !== 'fr' && locale !== 'en') || typeof name !== 'string' || !name.trim() || name.length > 100)
          return reply.code(400).send(errorBody(request,'INVALID_CATEGORY','Invalid category'));
        result = await store.renameCategory(actor.memberId,code,locale,name.trim());
      }
      if (result === 'deleted' || result === 'updated') return reply.code(204).send();
      return reply.code(result === 'in-use' ? 409 : result === 'missing' ? 404 : result === 'forbidden' ? 403 : 400)
        .send(errorBody(request,result,'Category could not be changed'));
    },
  });
  app.get('/staff/catalog', { schema: { hide: true }, preHandler: [authenticate, reviewer] }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { q = '', kind = '', page = '1', status = 'all' } = request.query as { q?: unknown; kind?: unknown; page?: unknown; status?: unknown };
    if (typeof q !== 'string' || q.length > 100 || (kind !== '' && !editorialKinds.some(value => value === kind)) ||
      typeof kind !== 'string' || (status !== 'all' && status !== 'archived' && status !== 'active') || typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) {
      return reply.code(400).send(errorBody(request, 'INVALID_FILTER', 'Invalid catalog filter'));
    }
    try {
      return await store.list(q.trim(), kind, Number(page), status);
    } catch {
      return reply.code(503).send(errorBody(request, 'STAFF_CATALOG_UNAVAILABLE', 'Please retry later'));
    }
  });
  app.get<{ Params: { id: string } }>('/staff/catalog/:id', {
    schema: { hide: true }, preHandler: [authenticate, reviewer],
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { id } = request.params;
    if (!uuid.test(id)) return reply.code(404).send(errorBody(request, 'NOT_FOUND', 'Record not found'));
    try {
      const existing = await store.source(id);
      if (!existing) return reply.code(404).send(errorBody(request, 'NOT_FOUND', 'Record not found'));
      return existing;
    } catch {
      return reply.code(503).send(errorBody(request, 'STAFF_CATALOG_UNAVAILABLE', 'Please retry later'));
    }
  });
  app.patch<{ Params: { id: string }; Body: { archived?: unknown } }>('/staff/catalog/:id', {
    schema: { hide: true }, bodyLimit: 512, preHandler: [authenticate, protect],
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const actor = request.staff!.session;
    if (!actor.roles.includes('publisher'))
      return reply.code(403).send(errorBody(request, 'STAFF_FORBIDDEN', 'Publisher access required'));
    if (!uuid.test(request.params.id) || typeof request.body?.archived !== 'boolean')
      return reply.code(400).send(errorBody(request, 'INVALID_ARCHIVE_ACTION', 'Invalid archive action'));
    try {
      const result = await store.setArchived(actor.memberId, request.params.id, request.body.archived);
      if (result === 'saved') return reply.code(204).send();
      const code = result === 'not-found' ? 404 : result === 'forbidden' ? 403 : 409;
      return reply.code(code).send(errorBody(request, result, 'Archive action could not be applied'));
    } catch {
      return reply.code(503).send(errorBody(request, 'STAFF_CATALOG_UNAVAILABLE', 'Please retry later'));
    }
  });

}
