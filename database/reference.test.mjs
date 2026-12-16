import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

const json = async (name) => JSON.parse(await readFile(new URL(`../reference/${name}`, import.meta.url), 'utf8'));
const schema = (version) => readFile(new URL(`./migrations/${version}.sql`, import.meta.url), 'utf8');

async function testDatabase(t) {
  let database;
  if (process.env.DATABASE_URL) {
    const base = new URL(process.env.DATABASE_URL);
    const admin = new pg.Client({ connectionString: base.href });
    await admin.connect();
    t.after(() => admin.end());
    const name = `editorial_test_${randomUUID().replaceAll('-', '')}`;
    await admin.query(`CREATE DATABASE ${name} TEMPLATE template0`);
    base.pathname = `/${name}`;
    database = new pg.Client({ connectionString: base.href });
    await database.connect();
    t.after(async () => {
      await database.end();
      const drop = new pg.Client({ connectionString: process.env.DATABASE_URL });
      try {
        await drop.connect();
        await drop.query(`DROP DATABASE ${name}`);
      } finally {
        await drop.end();
      }
    });
  } else {
    database = new PGlite();
    t.after(() => database.close());
  }
  await database.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'places_editor') THEN CREATE ROLE places_editor; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'places_reader') THEN CREATE ROLE places_reader; END IF;
    END $$;
  `);
  const run = (sql) => database.exec ? database.exec(sql) : database.query(sql);
  await run(await schema('001_roles_and_schemas'));
  const migration = await schema('004_editorial_reference').catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
  if (migration) await run(migration);
  const relation = await database.query("SELECT to_regclass('editorial.administrative_unit') IS NOT NULL AS ready");
  assert.equal(relation.rows[0].ready, true, 'the migrated database must have a typed editorial reference table');
  return database;
}

test('the editorial import is faithful, transactional and safe to retry on the same edition', async (t) => {
  const database = await testDatabase(t);
  const [catalog, registry] = await Promise.all([json('congo.json'), json('identities.json')]);
  const { importEditorialReference } = await import('./seed-reference.mjs');
  const retired = '00000000-0000-4000-8000-000000000042';
  registry.ids['cg:test:retired'] = retired;

  const run = (sql) => database.exec ? database.exec(sql) : database.query(sql);
  await run(`CREATE FUNCTION reject_test_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'test interrupted import'; END $$;
    CREATE TRIGGER reject_test_evidence BEFORE INSERT ON editorial.administrative_evidence
    FOR EACH ROW EXECUTE FUNCTION reject_test_evidence();`);
  await assert.rejects(importEditorialReference(database, catalog, registry), /test interrupted import/);
  for (const table of ['place_identity', 'reference_import', 'administrative_unit', 'reference_source', 'administrative_evidence']) {
    const { rows } = await database.query(`SELECT count(*)::int AS count FROM editorial.${table}`);
    assert.equal(rows[0].count, 0, `${table} must be rolled back`);
  }
  await run('DROP TRIGGER reject_test_evidence ON editorial.administrative_evidence; DROP FUNCTION reject_test_evidence();');

  assert.equal(await importEditorialReference(database, catalog, registry), 'imported');
  const actual = await database.query('SELECT id, kind, name, parent_id FROM editorial.administrative_unit ORDER BY id');
  const expected = catalog.entries.map(({ entity }) => ({
    id: entity.id,
    kind: entity.kind,
    name: entity.name,
    parent_id: entity.parentId,
  })).sort((left, right) => left.id.localeCompare(right.id));
  assert.equal(actual.rows.length, 4353);
  assert.deepEqual(actual.rows, expected);
  const counts = await database.query('SELECT kind, count(*)::int AS count FROM editorial.administrative_unit GROUP BY kind');
  assert.deepEqual(Object.fromEntries(counts.rows.map(({ kind, count }) => [kind, count])), {
    country: 1, department: 15, commune: 16, district: 92, arrondissement: 23,
    'urban-community': 47, 'rural-community': 92, neighborhood: 782, village: 3285,
  });
  const registryCount = await database.query("SELECT count(*)::int AS count FROM editorial.identity_alias WHERE namespace = 'canonical'");
  assert.equal(registryCount.rows[0].count, 4354);
  const retiredIdentity = await database.query(`
    SELECT identity.id FROM editorial.place_identity AS identity
    LEFT JOIN editorial.administrative_unit AS unit ON unit.id = identity.id
    WHERE identity.id = $1 AND unit.id IS NULL`, [retired]);
  assert.deepEqual(retiredIdentity.rows, [{ id: retired }]);
  const stored = await database.query('SELECT coverage FROM editorial.reference_import');
  assert.deepEqual(stored.rows[0].coverage, catalog.coverage);
  const bacongo = '05d80510-ca0a-4fee-ae4f-44f17e3a8173';
  const evidence = await database.query('SELECT detail FROM editorial.administrative_evidence WHERE unit_id = $1 ORDER BY ordinal', [bacongo]);
  assert.deepEqual(evidence.rows.map(({ detail }) => detail), catalog.entries.find(({ entity }) => entity.id === bacongo).evidence);
  assert.ok(evidence.rows[0].detail.locator.includes('PDF p.130'));

  await assert.rejects(database.query('UPDATE editorial.administrative_unit SET parent_id = id WHERE id = $1', [bacongo]), { code: '23503' });
  await assert.rejects(database.query('INSERT INTO editorial.place_identity(id) VALUES ($1)', [bacongo]), { code: '23505' });
  const allocated = await database.query('INSERT INTO editorial.place_identity DEFAULT VALUES RETURNING id');
  assert.match(allocated.rows[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

  await database.query("UPDATE editorial.administrative_unit SET name = 'Bacongo (test correction)' WHERE id = $1", [bacongo]);
  const snapshot = await database.query('SELECT id, name, xmin::text AS version FROM editorial.administrative_unit ORDER BY id');
  assert.equal(await importEditorialReference(database, catalog, registry), 'unchanged');
  const replay = await database.query('SELECT id, name, xmin::text AS version FROM editorial.administrative_unit ORDER BY id');
  assert.deepEqual(replay.rows, snapshot.rows);
  assert.equal(replay.rows.find(({ id }) => id === bacongo).name, 'Bacongo (test correction)');
  const mutatedEdition = { ...catalog, coverage: { ...catalog.coverage, notes: ['test mutation'] } };
  await assert.rejects(importEditorialReference(database, mutatedEdition, registry), /different fingerprint/);

  const evidenceRevision = structuredClone(catalog);
  evidenceRevision.datasetVersion = catalog.datasetVersion + '-test-evidence';
  const revisedProof = evidenceRevision.entries.find(({ entity }) => entity.id === bacongo).evidence[0];
  revisedProof.locator = 'Reviewed evidence locator';
  assert.equal(await importEditorialReference(database, evidenceRevision, registry), 'imported');
  assert.equal(await importEditorialReference(database, evidenceRevision, registry), 'unchanged');
  const revisions = await database.query(`SELECT dataset_version, detail->>'locator' AS locator
    FROM editorial.administrative_evidence WHERE unit_id = $1 AND ordinal = 1 ORDER BY dataset_version`, [bacongo]);
  assert.deepEqual(revisions.rows, [
    { dataset_version: catalog.datasetVersion, locator: evidence.rows[0].detail.locator },
    { dataset_version: evidenceRevision.datasetVersion, locator: revisedProof.locator },
  ]);
  const afterRevision = await database.query('SELECT id, name, xmin::text AS version FROM editorial.administrative_unit ORDER BY id');
  assert.deepEqual(afterRevision.rows, snapshot.rows);

  await database.query('SET ROLE places_reader');
  await assert.rejects(database.query('SELECT * FROM editorial.administrative_unit'), { code: '42501' });
  await database.query('RESET ROLE');
});
