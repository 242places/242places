import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { postgresStaffCatalog } from '../src/staff/catalog.ts';
import { createEditorialDatabase, installLocalityWorkflow } from './support/database.ts';

test('editorial catalogue pages over the matching records and includes their parent names', async t => {
  const db = await createEditorialDatabase();
  t.after(() => db.close());
  await db.exec(await readFile(new URL('../../../database/migrations/004_editorial_reference.sql', import.meta.url), 'utf8'));
  const country = randomUUID();
  await db.query('INSERT INTO editorial.place_identity VALUES ($1)', [country]);
  await db.query("INSERT INTO editorial.administrative_unit (id, kind, name) VALUES ($1, 'country', 'Parent territory')", [country]);
  for (let index = 0; index < 14; index++) {
    const id = randomUUID();
    await db.query('INSERT INTO editorial.place_identity VALUES ($1)', [id]);
    await db.query("INSERT INTO editorial.administrative_unit (id, kind, name, parent_id, parent_kind) VALUES ($1, 'department', $2, $3, 'country')",
      [id, 'Synthetic ' + String(index).padStart(2, '0'), country]);
  }
  await db.exec(await readFile(new URL('../../../database/migrations/012_catalogue_archiving.sql', import.meta.url), 'utf8'));
  await installLocalityWorkflow(db);
  const { list, source, setArchived } = postgresStaffCatalog(db);
  assert.equal((await list('synthetic', 'department', 1)).items.length, 12);
  const second = await list('SYNTHETIC', 'department', 2);
  assert.equal(second.total, 14);
  assert.deepEqual(second.items.map(({ name, parent }) => [name, parent]), [
    ['Synthetic 12', 'Parent territory'], ['Synthetic 13', 'Parent territory'],
  ]);
  assert.deepEqual(await list('Synthetic', 'department', 3), { items: [], total: 14 });
  assert.deepEqual(await list('%', '', 1), { items: [], total: 0 });
  const leaf = second.items[0]!.id;
  await db.exec(`INSERT INTO editorial.reference_import (dataset_version,fingerprint,coverage) VALUES ('test',repeat('a',64),'{}');
    INSERT INTO editorial.reference_source (dataset_version,id,detail) VALUES ('test','official','{"url":"https://example.test/gazette"}')`);
  await db.query("INSERT INTO editorial.administrative_evidence VALUES ('test', $1, 1, 'official', '{}')", [leaf]);
  assert.deepEqual(await source(leaf), { source: "https://example.test/gazette" });
  assert.deepEqual(await source(country), { source: null });
  assert.equal(await source(randomUUID()), undefined);
  const publisher = randomUUID();
  await db.query("INSERT INTO editorial.staff_member (id,email,roles) VALUES ($1,'publisher@example.test','{publisher}')", [publisher]);
  await db.exec('SET ROLE places_editor');
  await assert.rejects(db.query('UPDATE editorial.administrative_unit SET archived_at = now() WHERE id = $1', [leaf]), /permission denied/);
  assert.equal(await setArchived(randomUUID(), leaf, true), 'forbidden');
  assert.equal(await setArchived(publisher, country, true), 'protected');
  assert.equal(await setArchived(publisher, leaf, true), 'saved');
  assert.equal((await list('Synthetic 12', 'department', 1, 'archived')).items[0]?.archived, true);
  assert.deepEqual(await list('Synthetic 12', 'department', 1, 'active'), { items: [], total: 0 });
  assert.equal(await setArchived(publisher, leaf, false), 'saved');
  assert.equal((await list('Synthetic 12', 'department', 1)).items[0]?.archived, false);
});
