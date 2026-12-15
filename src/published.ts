import { createHash } from 'node:crypto';
import { createCatalog } from './domain/catalog.ts';
import type { Entity, SnapshotMetadata } from './types.ts';
import { canonicalJson } from './validation.ts';

export interface PublishedEdition {
  metadata: SnapshotMetadata;
  entities: Entity[];
  photoExclusions?: Record<string, string[]>;
  coverage: { status: 'partial'; completeGeographicInventory: false; reviewedAt: string | null;
    referenceCounts: Record<string, number>; sourceDates: string[] };
}

export const editionId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export function editionDigest(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex');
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
  return createCatalog({ ...edition, provenance: {}, issues: {} });
}
