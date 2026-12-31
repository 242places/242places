import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { applyPhotoWithdrawals, switchEdition } from './publish-edition.mjs';
import { importEditorialReference } from './seed-reference.mjs';
import { createEditorialDatabase } from '../apps/api/tests/support/database.ts';
import { PGlite } from '@electric-sql/pglite';

test('an edition is immutable and its active pointer can be rolled back', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('CREATE ROLE places_reader NOLOGIN; CREATE SCHEMA published; GRANT USAGE ON SCHEMA published TO places_reader;');
  await db.exec(await readFile(new URL('./migrations/008_published_editions.sql', import.meta.url), 'utf8'));
  const edition = id => db.query('INSERT INTO published.edition (id, payload, sha256) VALUES ($1,$2,encode(sha256(convert_to($2,\'UTF8\')),\'hex\'))', [id, '{}']);
  const current = async () => (await db.query('SELECT edition_id FROM published.edition_pointer WHERE singleton')).rows[0].edition_id;
  await edition('staging-a');
  await edition('staging-b');
  await db.query("UPDATE published.edition_pointer SET edition_id = 'staging-a' WHERE singleton");
  assert.equal(await current(), 'staging-a');
  await db.query("UPDATE published.edition_pointer SET edition_id = 'staging-b' WHERE singleton");
  assert.equal(await current(), 'staging-b');
  await assert.rejects(db.query("UPDATE published.edition SET payload = '{\"private\":true}' WHERE id = 'staging-a'"), /immutable/i);
  await db.query("UPDATE published.edition_pointer SET edition_id = 'staging-a' WHERE singleton");
  assert.equal(await current(), 'staging-a');
  await db.exec('SET ROLE places_reader');
  assert.equal(await current(), 'staging-a');
  await assert.rejects(db.query("UPDATE published.edition_pointer SET edition_id = 'staging-b' WHERE singleton"), /permission denied/);
});

test('the approved projection withholds undocumented records and private evidence fields', async () => {
  const { validateCongoReference } = await import('../src/congo.ts');
  const { approvedProjection } = await import('./publish-edition.mjs');
  const input = JSON.parse(await readFile(new URL('../reference/congo.json', import.meta.url), 'utf8'));
  const reference = validateCongoReference(input);
  const rows = input.entries.map(({ entity, evidence }) => ({
    id: entity.id, kind: entity.kind, name: entity.name, parent_id: entity.parentId,
    attributes: { ...entity, submitterEmail: 'synthetic@example.test', editorialNotes: 'private marker' },
    sources: evidence.map(item => item.sourceId),
  }));
  const sources = input.sources.map(detail => ({ id: detail.id, detail: { ...detail, reviewer: 'private marker' } }));
  const unreviewedSource = {
    ...reference.metadata.sources[0],
    id: 'synthetic-official-source',
    license: 'Official document — factual transcription only',
  };
  assert.throws(() => approvedProjection('staging-test', {
    ...reference, metadata: { ...reference.metadata, sources: [...reference.metadata.sources, unreviewedSource] },
  }, rows, [...sources, { id: unreviewedSource.id, detail: unreviewedSource }]),
  /explicit rights decision.*synthetic-official-source/i);
  const edition = approvedProjection('staging-test',reference,rows,sources);
  assert.equal(edition.entities.length, 422);
  const newlyDocumentedDistricts = ['Mouyondzi', 'Okoyo', 'Tchiamba-Nzassi'];
  assert.deepEqual(edition.entities.filter(entity => entity.kind === 'district' &&
    newlyDocumentedDistricts.includes(entity.name)).map(entity => entity.name).sort(), newlyDocumentedDistricts);
  assert.equal(edition.coverage.referenceCounts['urban-community'], 47);
  for (const id of ['arrete-1415-2025', 'decret-2025-183', 'jo-2011-21', 'jo-2025-22']) {
    const source = input.sources.find(source => source.id === id);
    assert.ok(edition.metadata.sources.some(published => published.url === source.url &&
      published.attribution === source.attribution), id);
  }
  const parentIds = new Set(edition.entities.map(entity => entity.parentId));
  const leaf = edition.entities.find(entity => !parentIds.has(entity.id));
  assert.ok(leaf);
  const archived = approvedProjection('archived',reference,rows.map(row =>
    row.id === leaf.id ? {...row, archived_at: '2026-12-15'} : row),sources);
  assert.equal(archived.entities.length, 421);
  assert.ok(!archived.entities.some(entity => entity.id === leaf.id));
  assert.equal(edition.coverage.referenceCounts.country,1);
  assert.doesNotMatch(JSON.stringify(edition), /private marker|submitterEmail|synthetic@example|NOASSERTION|rawLabel|locator/);
  const published = new Set(edition.entities.map(entity => entity.id));
  for (const entity of edition.entities) {
    assert.ok(entity.parentId === null || published.has(entity.parentId));
    assert.ok(reference.provenance[entity.id].some(proof => {
      const source = input.sources.find(source => source.id === proof.sourceId);
      return source.license.startsWith('Official');
    }));
  }
  assert.throws(() => approvedProjection('invalid',reference,[{...rows[0],name:'Unapproved change'},...rows.slice(1)],sources),
    /separately approved/);
});

test('published photo removals are limited to explicitly associated photos and localities in the edition', () => {
  const photos = [
    { id: 'shared', placeId: 'a', relatedPlaceIds: ['b'], reviewStatus: 'approved' },
    { id: 'pending', placeId: 'a', reviewStatus: 'pending' },
  ];
  const edition = { entities: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
  applyPhotoWithdrawals(edition, [
    { placeId: 'a', removedPhotoIds: ['shared', 'shared', 'pending'] },
    { placeId: 'outside-edition', removedPhotoIds: ['shared'] },
    { placeId: 'c', removedPhotoIds: ['shared'] },
  ], photos);
  assert.deepEqual(edition.photoExclusions, { a: ['shared'] });
});

test('the public edition applies an approved photo withdrawal and rollback restores its association', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec('CREATE ROLE places_intake NOLOGIN');
  for (const migration of ['004_editorial_reference', '006_contributions', '007_contribution_review',
    '008_published_editions', '011_staff_place_drafts', '012_catalogue_archiving']) {
    await db.exec(await readFile(new URL(`./migrations/${migration}.sql`, import.meta.url), 'utf8'));
  }
  // PGlite runs the non-spatial definition. PostGIS exercises the complete migration in test.sh.
  const sql = async name => readFile(new URL('./migrations/' + name + '.sql', import.meta.url), 'utf8');
  await db.exec((await sql('005_editorial_places')).split('CREATE TABLE editorial.geographic_observation')[0]);
  for (const name of ['009_contribution_photos','013_staff_proposal_photos','015_poi_evidence','016_poi_review','017_poi_categories','018_poi_photos'])
    await db.exec(await sql(name));
  const [catalog, registry, photos] = await Promise.all(['reference/congo.json', 'reference/identities.json', 'media/photos.json']
    .map(file => readFile(new URL('../' + file, import.meta.url), 'utf8').then(JSON.parse)));
  await importEditorialReference(db, catalog, registry);
  const published = async () => JSON.parse((await db.query(`SELECT e.payload FROM published.edition_pointer p
    JOIN published.edition e ON e.id = p.edition_id WHERE singleton`)).rows[0].payload);
  await switchEdition(db, 'publish', 'photos-before', null);
  const before = await published();
  const publishedPlaces = new Set(before.entities.map(entity => entity.id));
  const photo = photos.find(photo => photo.reviewStatus === 'approved' && publishedPlaces.has(photo.placeId));
  assert.ok(photo);
  const staff = randomUUID(), draft = randomUUID();
  await db.query("INSERT INTO editorial.staff_member (id, email, roles) VALUES ($1,'photo-reviewer@example.test','{reviewer}')", [staff]);
  await db.query(`INSERT INTO editorial.contribution
    (id, request_digest, payload_digest, tracking_digest, expires_at, proposal, staff_author_id)
    VALUES ($1, repeat('a',64), repeat('b',64), repeat('c',64), now(), $2, $3)`,
  [draft, { type: 'correction', placeId: photo.placeId, removedPhotoIds: [photo.id] }, staff]);
  await switchEdition(db, 'publish', 'photos-pending', 'photos-before');
  assert.equal((await published()).photoExclusions, undefined);
  const decision = await db.query("SELECT editorial.review_contribution($1,$2,'approve','Verified',1,$3) AS result",
    [draft, staff, randomUUID()]);
  assert.equal(decision.rows[0].result, 'accepted');
  await switchEdition(db, 'publish', 'photos-after', 'photos-pending');
  assert.deepEqual((await published()).photoExclusions, { [photo.placeId]: [photo.id] });
  await switchEdition(db, 'rollback', 'photos-before', 'photos-after');
  assert.deepEqual(await published(), before);

  const parentId = before.entities.find(row => row.kind === 'arrondissement').id;
  const ticket = randomUUID();
  await db.query(`INSERT INTO editorial.contribution
    (id, request_digest, payload_digest, tracking_digest, expires_at, proposal)
    VALUES ($1,repeat('d',64),repeat('e',64),repeat('f',64),now(),$2)`, [ticket,
    { type:'new-poi', title:'Synthetic market', category:'market', source:'private marker', parentId }]);
  await db.query("SELECT editorial.review_contribution($1,$2,'approve','Checked',1,$3)", [ticket,staff,randomUUID()]);
  const {id} = (await db.query('SELECT id FROM editorial.point_of_interest')).rows[0];
  await switchEdition(db,'publish','withheld','photos-before');
  assert.deepEqual((await published()).pois ?? [], []);
  await db.query(`UPDATE editorial.poi_evidence SET reuse_decision='approved',public_credit='Test source'
    WHERE poi_id=$1 AND fact<>'category'`,[id]);
  await switchEdition(db,'publish','partial','withheld');
  assert.deepEqual((await published()).pois ?? [], []);
  await db.query(`UPDATE editorial.poi_evidence SET reuse_decision='approved',public_credit='Test source'
    WHERE poi_id=$1 AND fact='category'`,[id]);
  await switchEdition(db,'publish','cleared','partial');
  const visible = await published();
  assert.deepEqual(visible.pois, [{ id, name:'Synthetic market', administrativeId:parentId,
    category:'market', credits:['Test source'], revision:1 }]);
  assert.equal(visible.coverage.poiCount,1);
  const { editionCatalog } = await import('../src/published.ts');
  assert.throws(() => editionCatalog({...visible, pois:[{...visible.pois[0], private_notes:'hidden'}]}), /Invalid public POI/);
  assert.throws(() => editionCatalog({...visible, coverage:{...visible.coverage,poiCount:0}}), /coverage/);
  assert.doesNotMatch(JSON.stringify(visible), /private marker|source_ref|private_notes/);
  await db.query("UPDATE editorial.administrative_unit SET archived_at=now() WHERE id=$1",[parentId]);
  await switchEdition(db,'publish','archived','cleared');
  assert.deepEqual((await published()).pois, []);
  await switchEdition(db,'rollback','cleared','archived');
  assert.deepEqual(await published(),visible);
});
