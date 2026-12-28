import { Type, type Static } from 'typebox';
import type { FastifyInstance } from 'fastify';
import { publishedPois, RESOURCE_NAMES, type GeographicCatalog } from '242places';
import { errorBody } from '../plugins/errors.ts';
import { errorResponses, idParams, listMetadata, metadata, noQuery, paginationProperties, uuid } from '../schemas/common.ts';
import { meta } from './resources.ts';

const poi = Type.Object({id:uuid, name:Type.String(), category:Type.String(), administrativeId:uuid,
  address:Type.Optional(Type.String()),secondaryCategories:Type.Optional(Type.Array(Type.String())),
  revision:Type.Integer(), credits:Type.Array(Type.String()),
  position:Type.Optional(Type.Object({longitude:Type.Number(),latitude:Type.Number(),role:Type.String(),credit:Type.String()}))});
const category = Type.Object({ code:Type.String(), fr:Type.String(), en:Type.String() });
const query = Type.Object({...paginationProperties, administrativeId:Type.Optional(uuid),
  scope:Type.Optional(Type.Union([Type.Literal('direct'),Type.Literal('descendants')])),
  category:Type.Optional(Type.String({pattern:'^[a-z0-9-]{1,64}$'}))}, {additionalProperties:false});
const fold = (value:string) => value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();

export function poiPage(catalog:GeographicCatalog, options:Static<typeof query> = {}) {
  const {administrativeId,scope,category,q='',limit=50,offset=0} = options;
  const needle = fold(q);
  const rows = publishedPois(catalog, administrativeId, scope === 'direct').pois
    .filter(row => (!category || row.category === category || row.secondaryCategories?.includes(category)) && fold(row.name).includes(needle));
  return {data:rows.slice(offset,offset+limit), meta:{...meta(catalog),total:rows.length,limit,offset}};
}

export function registerPois(app:FastifyInstance, fallback:GeographicCatalog) {
  app.get('/v1/poi-categories',{schema:{tags:['poi-categories'],summary:'List POI categories',querystring:noQuery,
    response:{200:Type.Object({data:Type.Array(category),meta:metadata}),...errorResponses}}}, async request => {
    const catalog = request.published?.catalog ?? fallback;
    return {data:publishedPois(catalog).categories,meta:meta(catalog)};
  });
  app.get<{Querystring:Static<typeof query>}>('/v1/pois',{schema:{tags:['pois'],summary:'List points of interest',
    querystring:query,response:{200:Type.Object({data:Type.Array(poi),meta:listMetadata}),...errorResponses}}}, async (request,reply) => {
    const catalog = request.published?.catalog ?? fallback;
    const parent = request.query.administrativeId;
    if (parent && !RESOURCE_NAMES.some(resource => catalog.find(resource,parent)))
      return reply.code(404).send(errorBody(request,'NOT_FOUND','Unknown administrative unit'));
    return poiPage(catalog,request.query);
  });
  app.get<{Params:{id:string}}>('/v1/pois/:id',{schema:{tags:['pois'],summary:'Read one point of interest',
    params:idParams,querystring:noQuery,response:{200:Type.Object({data:poi,meta:metadata}),...errorResponses}}}, async (request,reply) => {
    const catalog = request.published?.catalog ?? fallback;
    const data = publishedPois(catalog).pois.find(row => row.id === request.params.id);
    if (!data) return reply.code(404).send(errorBody(request,'NOT_FOUND','Unknown POI'));
    return {data,meta:meta(catalog)};
  });
}
