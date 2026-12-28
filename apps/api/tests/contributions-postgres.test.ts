import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { postgresContributions, type ContributionRecord } from '../src/contributions/store.ts';

const migration = new URL('../../../database/migrations/006_contributions.sql', import.meta.url);

test('intake SQL can create and retrieve receipts, but cannot read evidence or edit a decision', async t => {
  const database = new PGlite();
  t.after(() => database.close());
  await database.exec('CREATE SCHEMA editorial; CREATE ROLE places_intake NOLOGIN;');
  await database.exec(await readFile(migration, 'utf8'));
  await database.exec('SET ROLE places_intake');
  const store = postgresContributions(database);
  const record: ContributionRecord = {
    id: randomUUID(), requestDigest: 'a'.repeat(64), payloadDigest: 'b'.repeat(64),
    trackingDigest: 'c'.repeat(64), expiresAt: new Date('2027-03-01T00:00:00Z'),
    input: { type: 'correction', title: 'Proposed label', description: 'Synthetic description',
      source: 'Synthetic evidence', permission: true, placeId: randomUUID() },
  };
  const saves = await Promise.all([store.save(record), store.save({ ...record, id: randomUUID() })]);
  assert.equal(saves[0].id, saves[1].id);
  const id = saves[0].id;
  const now = new Date('2027-01-01T00:00:00Z');
  assert.equal(await store.status(id, record.trackingDigest, now), 'pending');
  assert.equal(await store.status(id, 'd'.repeat(64), now), undefined);
  assert.equal(await store.status(id, record.trackingDigest, record.expiresAt), undefined);
  await assert.rejects(database.query('SELECT proposal FROM editorial.contribution'), /permission denied/);
  await assert.rejects(database.query("UPDATE editorial.contribution SET status = 'approved'"), /permission denied/);
  await database.exec('RESET ROLE');
  await database.query('UPDATE editorial.contribution SET revoked_at = now() WHERE id = $1', [id]);
  await database.exec('SET ROLE places_intake');
  assert.equal(await store.status(id, record.trackingDigest, now), undefined);
});

test('photo variants are stored only for the winning proposal and removal is reversible', async t => {
  const database = new PGlite();
  t.after(() => database.close());
  await database.exec("CREATE ROLE places_intake; CREATE ROLE places_editor; CREATE ROLE places_reader");
  for (const filename of ['001_roles_and_schemas', '002_staff_access', '006_contributions', '007_contribution_review', '009_contribution_photos','011_staff_place_drafts']) {
    await database.exec(await readFile(new URL('../../../database/migrations/' + filename + '.sql', import.meta.url), 'utf8'));
  }
  const { postgresModeration } = await import('../src/contributions/moderation-store.ts');
  const staff = randomUUID();
  await database.query("INSERT INTO editorial.staff_member (id, email, roles) VALUES ($1, 'reviewer@example.test', '{reviewer}')", [staff]);
  await database.exec('SET ROLE places_intake');
  const store = postgresContributions(database);
  const record: ContributionRecord = {
    id: randomUUID(), requestDigest: '1'.repeat(64), payloadDigest: '2'.repeat(64),
    trackingDigest: '3'.repeat(64), expiresAt: new Date('2027-03-01T00:00:00Z'),
    input: { type: 'new-place', parentId: randomUUID(), title: 'Example place', description: 'Example', source: 'Example', permission: true },
    photos: [{ digest: '4'.repeat(64), variants: [{ size: 384, width: 10, height: 8, data: Buffer.from('synthetic image bytes') }] }],
  };
  const first = await store.save(record);
  assert.equal((await store.save({ ...record, id: randomUUID() })).id, first.id);
  await assert.rejects(database.query('SELECT image FROM editorial.contribution_photo'), /permission denied/);

  await database.exec('RESET ROLE; SET ROLE places_reader');
  await assert.rejects(database.query('SELECT image FROM editorial.contribution_photo'), /permission denied/);
  await database.exec('RESET ROLE; SET ROLE places_editor');
  const moderation = postgresModeration(database);
  assert.deepEqual((await moderation.detail(first.id))?.photos, [{ slot: 1, removed: false }]);
  assert.deepEqual(await moderation.photo(first.id, 1), record.photos![0].variants[0].data);
  assert.equal(await moderation.setPhotoRemoved(first.id, randomUUID(), 1, true, 1), 'forbidden');
  assert.equal(await moderation.setPhotoRemoved(first.id, staff, 1, true, 1), 'accepted');
  assert.deepEqual((await moderation.detail(first.id))?.photos, [{ slot: 1, removed: true }]);
  assert.equal(await moderation.setPhotoRemoved(first.id, staff, 1, false, 1), 'conflict');
  assert.equal(await moderation.setPhotoRemoved(first.id, staff, 1, false, 2), 'accepted');
  assert.deepEqual((await moderation.detail(first.id))?.photos, [{ slot: 1, removed: false }]);
  await database.exec('RESET ROLE');
  assert.equal((await database.query('SELECT count(*)::int AS n FROM editorial.contribution_photo')).rows[0]?.n, 1);
  await database.query("UPDATE editorial.contribution_photo SET removed_at = now() - interval '31 days'");
  const purge = await readFile(new URL('../../../database/purge-contribution-photos.sql', import.meta.url), 'utf8');
  await database.exec(purge.split('\n').filter(line => !line.startsWith('\\') && !line.startsWith('SET LOCAL ROLE')).join('\n'));
  assert.equal((await database.query('SELECT count(*)::int AS n FROM editorial.contribution_photo')).rows[0]?.n, 0);
  assert.equal((await database.query('SELECT count(*)::int AS n FROM editorial.contribution')).rows[0]?.n, 1);
});
