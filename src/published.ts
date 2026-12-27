import { createHash } from 'node:crypto';
import { createCatalog } from './domain/catalog.ts';
import type { Entity, SnapshotMetadata } from './types.ts';
import { canonicalJson } from './validation.ts';

export interface PublishedEdition {
  metadata: SnapshotMetadata;
  entities: Entity[];
  pois?: { id: string; administrativeId: string; name: string; category: string; revision: number; credits: string[] }[];
  poiCategories?: { code: string; fr: string; en: string }[];
  photoExclusions?: Record<string, string[]>;
  coverage: { poiCount?: number; status: 'partial'; completeGeographicInventory: false; reviewedAt: string | null;
    referenceCounts: Record<string, number>; sourceDates: string[] };
}

export const editionId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export function editionDigest(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

const poiData = new WeakMap<ReturnType<typeof createCatalog>, Pick<PublishedEdition,'pois'|'poiCategories'>>();
export function publishedPois(catalog: ReturnType<typeof createCatalog>, parent?: string, direct = false) {
  const edition = poiData.get(catalog);
  const pois = (edition?.pois ?? []).filter(row => !parent || row.administrativeId === parent ||
    (!direct && catalog.hasAncestor(row.administrativeId, parent)));
  return { pois, categories: edition?.poiCategories ?? [] };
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
          Object.keys(poi).some(key => !['id','name','administrativeId','category','revision','credits'].includes(key))) {
        throw new Error('Invalid public POI');
      }
      ids.add(poi.id);
    }
  }
  const catalog = createCatalog({ ...edition, provenance: {}, issues: {} });
  poiData.set(catalog, { pois: edition.pois ?? [], poiCategories: edition.poiCategories ?? [] });
  return catalog;
}
