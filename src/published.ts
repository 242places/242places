import { createHash } from 'node:crypto';
import { createCatalog } from './domain/catalog.ts';
import type { Entity, SnapshotMetadata } from './types.ts';
import { canonicalJson } from './validation.ts';

export interface PublishedEdition {
  metadata: SnapshotMetadata;
  entities: Entity[];
  pois?: { id: string; administrativeId: string; name: string; category: string; address?: string; secondaryCategories?: string[]; revision: number; credits: string[];
    position?: {longitude: number; latitude: number; role: 'centre'|'entrance'; credit: string} }[];
  poiCategories?: { code: string; fr: string; en: string }[];
  photoExclusions?: Record<string, string[]>;
  coverage: { poiCount?: number; status: 'partial'; completeGeographicInventory: false; reviewedAt: string | null;
    referenceCounts: Record<string, number>; sourceDates: string[] };
}

export const editionId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export function editionDigest(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

/** Export the verified points of one offline edition. Missing points stay absent. */
export function poiGeoJson(edition: PublishedEdition) {
  editionCatalog(edition);
  return {
    type: 'FeatureCollection' as const,
    features: (edition.pois ?? []).flatMap(({id,name,category,administrativeId,position,credits}) =>
      position ? [{type:'Feature' as const, id,
        properties:{name,category,administrativeId,credits,role:position.role,credit:position.credit,edition:edition.metadata.datasetVersion},
        geometry:{type:'Point' as const, coordinates:[position.longitude,position.latitude]},
      }] : []),
  };
}

const poiData = new WeakMap<ReturnType<typeof createCatalog>, Pick<PublishedEdition,'pois'|'poiCategories'>>();
export function publishedPois(catalog: ReturnType<typeof createCatalog>, parent?: string, direct = false) {
  const edition = poiData.get(catalog);
  const pois = (edition?.pois ?? []).filter(row => !parent || row.administrativeId === parent ||
    (!direct && catalog.hasAncestor(row.administrativeId, parent)));
  return { pois, categories: edition?.poiCategories ?? [
    {code:'market', fr:'Marché', en:'Market'}, {code:'clinic', fr:'Clinique', en:'Clinic'},
    {code:'hospital', fr:'Hôpital', en:'Hospital'}, {code:'post-office', fr:'Bureau de poste', en:'Post office'},
    {code:'restaurant', fr:'Restaurant', en:'Restaurant'}, {code:'hotel', fr:'Hôtel', en:'Hotel'},
  ] };
}

export function editionCatalog(edition: PublishedEdition) {
  if (!editionId.test(edition.metadata.datasetVersion) ||
      edition.metadata.sources.some(source => /NOASSERTION|ODbL/i.test(source.license))) {
    throw new Error('Invalid public edition metadata');
  }
  const counts: Record<string, number> = {};
  const ids = new Set<string>();
  for (const entity of edition.entities) {
    if (!entity.kind || ids.has(entity.id)) throw new Error('Invalid public edition identity');
    ids.add(entity.id);
    counts[entity.kind] = (counts[entity.kind] ?? 0) + 1;
  }
  if (canonicalJson(counts) !== canonicalJson(edition.coverage.referenceCounts)) {
    throw new Error('Public edition coverage counts do not match');
  }
  if (edition.pois || edition.poiCategories || edition.coverage.poiCount !== undefined) {
    const parents = new Set(ids);
    const categories = new Set(edition.poiCategories?.map(item => item.code));
    if (edition.coverage.poiCount !== edition.pois?.length || !edition.pois ||
        categories.size !== edition.poiCategories?.length) throw new Error('Invalid POI coverage');
    for (const poi of edition.pois) {
      if (ids.has(poi.id) || !parents.has(poi.administrativeId) || !categories.has(poi.category) ||
          !poi.credits.length || poi.credits.some(credit => !credit.trim()) || !poi.name.trim() ||
          !Number.isSafeInteger(poi.revision) || poi.revision < 1 ||
          Object.keys(poi).some(key => !['id','name','administrativeId','category','address','secondaryCategories','revision','credits','position'].includes(key))) {
        throw new Error('Invalid public POI');
      }
      const extra = poi.secondaryCategories;
      if ((poi.address !== undefined && (typeof poi.address !== 'string' || !poi.address.trim() || poi.address.length>300)) ||
          (extra !== undefined && (!Array.isArray(extra) || new Set(extra).size !== extra.length ||
            extra.some(code => code === poi.category || !categories.has(code))))) throw new Error('Invalid public POI details');
      const point = poi.position;
      if (point !== undefined && (!point || !Number.isFinite(point.longitude) || Math.abs(point.longitude)>180 ||
          !Number.isFinite(point.latitude) || Math.abs(point.latitude)>90 || !point.credit.trim() ||
          !['centre','entrance'].includes(point.role) ||
          Object.keys(point).some(key => !['longitude','latitude','role','credit'].includes(key)))) {
        throw new Error('Invalid public POI position');
      }
      ids.add(poi.id);
    }
  }
  const catalog = createCatalog({ ...edition, provenance: {}, issues: {} });
  poiData.set(catalog, { pois: edition.pois ?? [], ...(edition.poiCategories && { poiCategories: edition.poiCategories }) });
  return catalog;
}
