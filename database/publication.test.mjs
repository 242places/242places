import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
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
  const edition = approvedProjection('staging-test',reference,rows,sources);
  assert.equal(edition.entities.length,376);
  const parentIds = new Set(edition.entities.map(entity => entity.parentId));
  const leaf = edition.entities.find(entity => !parentIds.has(entity.id));
  assert.ok(leaf);
  const archived = approvedProjection('archived',reference,rows.map(row =>
    row.id === leaf.id ? {...row, archived_at: '2026-12-15'} : row),sources);
  assert.equal(archived.entities.length,375);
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
