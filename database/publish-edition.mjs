import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { canonicalJson } from '../src/validation.ts';
import { validateCongoReference } from '../src/congo.ts';
import { editionCatalog, editionDigest, editionId } from '../src/published.ts';

// Explicit publication decisions under issue #49, independent of each source's license label.
const rightsDecisions = new Map([
  ['arrete-1856-2025', 'approved'], ['jo-2024-42', 'approved'], ['jo-2024-51', 'approved'],
  ['law-2003-03', 'approved'], ['copyright-1982-24', 'approved'], ['cg-jo-2022-28', 'approved'],
  ['arrete-1415-2025', 'approved'], ['decret-2025-183', 'approved'], ['jo-2011-21', 'approved'],
  ['jo-2025-22', 'approved'],
  ['cg-par-tsieme-2024-01', 'withheld'], ['cg-administrative-cascade-2026-11-14', 'withheld'],
]);
const kinds = new Set(['country','department','commune','district','arrondissement',
  'urban-community','rural-community','neighborhood','village']);

function publicEntity(entity) {
  const { id, kind, name, entityType, countryId, parentId, codes } = entity;
  const publicCodes = Object.fromEntries(Object.entries(codes ?? {}).filter(([key]) =>
    ['iso2','iso3','municipalNumber'].includes(key)));
  return { id, kind, name, entityType, countryId, parentId,
    ...(Object.keys(publicCodes).length ? { codes: publicCodes } : {}) };
}

export function approvedProjection(id, reference, rows, sources) {
  const pendingRights = reference.metadata.sources
    .filter(source => /^Official\b/i.test(source.license) && !rightsDecisions.has(source.id))
    .map(source => source.id).sort();
  if (pendingRights.length) {
    throw new Error(`An explicit rights decision is required for: ${pendingRights.join(', ')}`);
  }
  const baseline = new Map(reference.entities.map(entity => [entity.id, entity]));
  const sourceById = new Map(sources.filter(row => rightsDecisions.get(row.id) === 'approved' &&
    /^Official .*factual transcription only$/i.test(row.detail.license)).map(row => [row.id, row.detail]));
  const eligible = new Map();
  for (const row of rows) {
    const reviewed = baseline.get(row.id);
    if (!reviewed || !kinds.has(row.kind)) throw new Error('Unknown editorial record in this baseline');
    const publicRow = publicEntity({ ...row.attributes, id: row.id, kind: row.kind, name: row.name, parentId: row.parent_id });
    if (canonicalJson(publicEntity(reviewed)) !== canonicalJson(publicRow)) {
      throw new Error('An editorial change needs a separately approved publication revision');
    }
    const reviewedSources = new Set(reference.provenance[row.id].map(item => item.sourceId));
    const evidence = row.sources.filter(source => reviewedSources.has(source) && sourceById.has(source));
    if (evidence.length && !row.archived_at) {
      eligible.set(row.id, { entity: publicRow, evidence });
    }
  }
  const hasPublicAncestry = (record) => {
    let parent = record.entity.parentId;
    while (parent !== null) {
      const ancestor = eligible.get(parent);
      if (!ancestor) return false;
      parent = ancestor.entity.parentId;
    }
    return true;
  };
  const publicRows = [...eligible.values()].filter(hasPublicAncestry);
  const entities = publicRows.map(row => row.entity).sort((a, b) => a.id.localeCompare(b.id, 'en'));
  const usedSources = new Set(publicRows.flatMap(row => row.evidence));
  const referenceCounts = {};
  for (const entity of entities) referenceCounts[entity.kind] = (referenceCounts[entity.kind] ?? 0) + 1;
  const edition = {
    metadata: { contractVersion: '1.0', datasetVersion: id, sources:
      [...usedSources].sort().map(key => {
        const { name, url, license, attribution, revision } = sourceById.get(key);
        return { name, url, license, attribution, revision };
      }) },
    entities,
    coverage: { status: 'partial', completeGeographicInventory: false, reviewedAt: reference.coverage.reviewedAt ?? null,
      referenceCounts, sourceDates: [...new Set(publicRows.flatMap(row =>
        reference.provenance[row.entity.id].filter(item => row.evidence.includes(item.sourceId))
          .map(item => item.observedAt).filter(Boolean)))].sort() },
  };
  editionCatalog(edition);
  return edition;
}

export function applyPhotoWithdrawals(edition, withdrawals, photos) {
  const included = new Set(edition.entities.map(entity => entity.id));
  const approvedPhotos = new Map(photos.filter(photo => photo.reviewStatus === 'approved').map(photo => [photo.id, photo]));
  const exclusions = new Map();
  for (const { placeId, removedPhotoIds } of withdrawals) {
    if (!included.has(placeId) || !Array.isArray(removedPhotoIds)) continue;
    for (const id of removedPhotoIds) {
      const photo = approvedPhotos.get(id);
      if (!photo || (photo.placeId !== placeId && !photo.relatedPlaceIds?.includes(placeId))) continue;
      if (!exclusions.has(placeId)) exclusions.set(placeId, new Set());
      exclusions.get(placeId).add(id);
    }
  }
  if (exclusions.size) {
    edition.photoExclusions = Object.fromEntries([...exclusions].map(([placeId, ids]) => [placeId, [...ids].sort()]));
  }
}

async function attachPublicPois(client, edition) {
  const parents = new Set(edition.entities.map(entity => entity.id));
  const {rows} = await client.query(`
    SELECT p.id,p.name,p.administrative_id AS "administrativeId",p.primary_category_code AS category,
      p.revision,array_agg(DISTINCT e.public_credit ORDER BY e.public_credit) AS credits
    FROM editorial.point_of_interest p
    JOIN editorial.poi_revision r ON r.poi_id=p.id AND r.revision=p.revision
    JOIN editorial.contribution c ON c.id=r.contribution_id AND c.status IN ('approved','published')
    JOIN editorial.poi_evidence e ON e.poi_id=p.id AND e.revision=p.revision
    WHERE p.status='approved' AND p.withdrawn_at IS NULL
      AND c.proposal->>'title'=p.name AND c.proposal->>'category'=p.primary_category_code
      AND c.proposal->>'parentId'=p.administrative_id::text
      AND e.fact IN ('name','administrative_id','category')
    GROUP BY p.id
    HAVING count(DISTINCT e.fact)=3 AND bool_and(e.reuse_decision='approved')
    ORDER BY p.id`);
  edition.pois = rows.filter(row => parents.has(row.administrativeId));
  // Secondary codes are part of the approved category set. Address has separate reuse clearance.
  const {rows: details} = await client.query(`
    SELECT p.id,p.address,c.proposal->>'address' AS submitted,
      c.proposal->'secondaryCategories' AS categories,
      ARRAY(SELECT category_code FROM editorial.poi_secondary_category WHERE poi_id=p.id ORDER BY category_code) AS codes,
      (SELECT array_agg(public_credit) FROM editorial.poi_evidence
       WHERE poi_id=p.id AND revision=p.revision AND fact='address' HAVING bool_and(reuse_decision='approved')) AS credits
    FROM editorial.point_of_interest p JOIN editorial.poi_revision r ON r.poi_id=p.id AND r.revision=p.revision
    JOIN editorial.contribution c ON c.id=r.contribution_id
    WHERE p.address IS NOT NULL OR c.proposal ? 'secondaryCategories'`);
  const visible = new Map(edition.pois.map(row => [row.id,row]));
  for (const row of details) {
    const poi = visible.get(row.id);
    if (!poi) continue;
    if (row.address && row.address === row.submitted && row.credits?.length) {
      poi.address = row.address;
      poi.credits = [...new Set([...poi.credits,...row.credits])].sort();
    }
    if (row.codes.length && row.codes.length === row.categories?.length && row.codes.every(code => row.categories.includes(code)))
      poi.secondaryCategories = row.codes;
  }
  edition.poiCategories = (await client.query(
    'SELECT code,label_fr AS fr,label_en AS en FROM editorial.poi_category ORDER BY code')).rows;
  edition.coverage.poiCount = edition.pois.length;
  const {rows: cleared} = await client.query(`SELECT e.poi_id, e.source_ref, e.public_credit
    FROM editorial.poi_evidence e JOIN editorial.point_of_interest p
      ON p.id=e.poi_id AND p.revision=e.revision
    WHERE e.fact='position' AND e.reuse_decision='approved'`);
  if (!cleared.length) return;
  const {rows: observations} = await client.query(`SELECT id,poi_id,role,
      ST_X(point) AS longitude,ST_Y(point) AS latitude
    FROM editorial.geographic_observation WHERE is_current AND point IS NOT NULL
    ORDER BY role='entrance' DESC, id`);
  const credits = new Map(cleared.map(e => [e.poi_id + '/' + e.source_ref, e.public_credit]));
  const indexed = new Map(edition.pois.map(p => [p.id, p]));
  for (const {id,poi_id,role,longitude,latitude} of observations) {
    const poi = indexed.get(poi_id);
    const credit = credits.get(poi_id + '/' + id);
    if (poi && !poi.position && credit) poi.position = {longitude,latitude,role,credit};
  }
}

async function projection(client, id) {
  const read = async name => JSON.parse(await readFile(new URL(`../reference/${name}`, import.meta.url), 'utf8'));
  const [raw, registry] = await Promise.all([read('congo.json'), read('identities.json')]);
  const reference = validateCongoReference(raw);
  const baseline = reference.metadata.datasetVersion;
  const {rows: [ledger]} = await client.query(
    'SELECT fingerprint FROM editorial.reference_import WHERE dataset_version=$1', [baseline]);
  if (ledger?.fingerprint !== editionDigest(canonicalJson({ catalog: raw, registry }))) {
    throw new Error('The reviewed reference fingerprint is missing from the editorial database');
  }
  const {rows} = await client.query(`SELECT unit.id,unit.kind,unit.name,unit.parent_id,unit.attributes,unit.archived_at,
    coalesce(array_agg(DISTINCT proof.source_id) FILTER (WHERE proof.source_id IS NOT NULL),'{}') AS sources
    FROM editorial.administrative_unit unit LEFT JOIN editorial.administrative_evidence proof
      ON proof.unit_id=unit.id AND proof.dataset_version=$1
    GROUP BY unit.id`, [baseline]);
  // Staff approvals update the catalogue. Only a reviewed baseline can release
  // new localities or names. Unexpected changes must still fail projection.
  const {rows: changes} = await client.query(`SELECT id, proposal->>'type' AS kind,
    proposal->>'placeId' AS target, proposal->>'title' AS title FROM editorial.contribution
    WHERE staff_author_id IS NOT NULL AND status IN ('approved','published')
      AND proposal->>'type' IN ('new-place','correction')`);
  const created = new Set(changes.filter(change => change.kind === 'new-place').map(change => change.id));
  const renamed = new Set(changes.filter(change => change.kind === 'correction')
    .map(change => change.target + ':' + change.title));
  const names = new Map(reference.entities.map(entity => [entity.id, entity.name]));
  const reviewedRows = rows.filter(row => names.has(row.id) || !created.has(row.id))
    .map(row => names.has(row.id) && renamed.has(row.id + ':' + row.name)
      ? { ...row, name: names.get(row.id) } : row);
  if (reviewedRows.length !== reference.entities.length) throw new Error('The reviewed baseline has missing or unapproved rows');
  const {rows: sources} = await client.query(
    'SELECT id, detail FROM editorial.reference_source WHERE dataset_version=$1', [baseline]);
  const edition = approvedProjection(id, reference, reviewedRows, sources);
  await attachPublicPois(client, edition);
  const {rows: withdrawals} = await client.query(`SELECT proposal->>'placeId' AS "placeId",
    proposal->'removedPhotoIds' AS "removedPhotoIds" FROM editorial.contribution
    WHERE staff_author_id IS NOT NULL AND status IN ('approved','published') AND proposal->>'type' = 'correction'
      AND proposal ? 'removedPhotoIds'`);
  if (withdrawals.length) {
    const photos = JSON.parse(await readFile(new URL('../media/photos.json', import.meta.url), 'utf8'));
    applyPhotoWithdrawals(edition, withdrawals, photos);
  }
  return edition;
}

export async function switchEdition(client, action, id, expected) {
  if (!['publish','rollback'].includes(action) || !editionId.test(id) ||
      !(expected === null || editionId.test(expected))) throw new Error('Invalid edition operation');
  // Serialize operators before opening a transaction snapshot. A blocked operator must see the latest pointer.
  await client.query('SELECT pg_advisory_lock(24250, 3)');
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    try {
      const {rows: [pointer]} = await client.query('SELECT edition_id FROM published.edition_pointer WHERE singleton');
      const {rows: [stored]} = await client.query('SELECT payload,sha256 FROM published.edition WHERE id=$1', [id]);
      if (pointer.edition_id !== expected && pointer.edition_id !== id) {
        throw new Error('Edition pointer changed since operator review');
      }
      const payload = action === 'publish' ? canonicalJson(await projection(client,id)) : stored?.payload;
      if (!payload) throw new Error('Edition not found');
      const sha256 = editionDigest(payload);
      if (stored && (stored.sha256 !== sha256 || editionDigest(stored.payload) !== sha256)) {
        throw new Error('The edition is immutable and its checksum must match');
      }
      const edition = JSON.parse(payload);
      if (edition.metadata.datasetVersion !== id) throw new Error('Edition identity mismatch');
      editionCatalog(edition);
      if (!stored) await client.query('INSERT INTO published.edition (id,payload,sha256) VALUES ($1,$2,$3)', [id,payload,sha256]);
      if (pointer.edition_id !== id) await client.query('UPDATE published.edition_pointer SET edition_id=$1 WHERE singleton', [id]);
      await client.query('COMMIT');
      return { edition: id, sha256, count: edition.entities.length, previous: pointer.edition_id };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(24250, 3)');
  }
}

async function main() {
  const [action,id,expected] = process.argv.slice(2);
  if (process.argv.length !== 5 || !process.env.EDITORIAL_MIGRATION_DATABASE_URL) {
    throw new Error('Usage: publish-edition.mjs publish|rollback EDITION EXPECTED_ACTIVE_ID|none');
  }
  const client = new pg.Client({ connectionString: process.env.EDITORIAL_MIGRATION_DATABASE_URL, connectionTimeoutMillis: 10000 });
  try {
    await client.connect();
    await client.query('SET ROLE places_migrator');
    console.log(JSON.stringify(await switchEdition(client, action, id, expected === 'none' ? null : expected)));
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error('Publication failed:', error.message); process.exitCode = 1; });
}
