import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import sharp from 'sharp';
import { postgresContributions, type ContributionRecord } from '../src/contributions/store.ts';
import { processNextPhotoUpload } from '../src/contributions/photo-worker.ts';
import { PhotoProcessorBusy } from '../src/contributions/photos.ts';
import { postgresModeration } from '../src/contributions/moderation-store.ts';

async function photoDatabase(t: { after(fn: () => unknown): void }) {
  const database = new PGlite();
  t.after(() => database.close());
  await database.exec('CREATE ROLE places_intake; CREATE ROLE places_editor; CREATE ROLE places_reader');
  for (const migration of ['001_roles_and_schemas', '002_staff_access', '006_contributions',
    '007_contribution_review', '009_contribution_photos', '011_staff_place_drafts', '014_contribution_photo_uploads', '019_photo_transfers']) {
    const file = new URL('../../../database/migrations/' + migration + '.sql', import.meta.url);
    await database.exec(await readFile(file, 'utf8'));
  }
  await database.exec(await readFile(new URL('../../../database/migrations/004_editorial_reference.sql', import.meta.url), 'utf8'));
  return database;
}

test('intake SQL can create and retrieve receipts, but cannot read evidence or edit a decision', async t => {
  const database = await photoDatabase(t);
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
  assert.deepEqual(await store.status(id, record.trackingDigest, now), { status: 'pending' });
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
  const database = await photoDatabase(t);
  const staff = randomUUID();
  await database.query("INSERT INTO editorial.staff_member (id, email, roles) VALUES ($1, 'reviewer@example.test', '{reviewer}')", [staff]);
  await database.exec('SET ROLE places_intake');
  const store = postgresContributions(database);
  const record: ContributionRecord = {
    id: randomUUID(), requestDigest: '1'.repeat(64), payloadDigest: '2'.repeat(64),
    trackingDigest: '3'.repeat(64), expiresAt: new Date('2027-03-01T00:00:00Z'),
    input: { type: 'new-place', parentId: randomUUID(), title: 'Example place', description: 'Example', source: 'Example', permission: true },
    uploads: [await sharp({ create: { width: 10, height: 8, channels: 3, background: 'orange' } }).jpeg().toBuffer()],
  };
  const first = await store.save(record);
  assert.equal((await store.save({ ...record, id: randomUUID() })).id, first.id);
  assert.deepEqual(await store.status(first.id, record.trackingDigest, new Date('2027-01-01')), {
    status: 'pending', photoStatus: 'processing',
  });
  await assert.rejects(database.query('SELECT image FROM editorial.contribution_photo'), /permission denied/);
  assert.equal(await processNextPhotoUpload(database), true);
  assert.equal(await processNextPhotoUpload(database), false);

  await database.exec('RESET ROLE; SET ROLE places_reader');
  await assert.rejects(database.query('SELECT image FROM editorial.contribution_photo'), /permission denied/);
  await database.exec('RESET ROLE; SET ROLE places_editor');
  const moderation = postgresModeration(database);
  assert.deepEqual((await moderation.detail(first.id))?.photos, [{ slot: 1, removed: false }]);
  const variant = await sharp((await moderation.photo(first.id, 1))!).metadata();
  assert.equal(variant.format, 'webp');
  assert.equal(variant.width, 10);
  assert.equal(variant.height, 8);
  assert.equal(variant.exif, undefined);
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

test('pending and failed photos cannot be approved, and rejection removes originals and variants', async t => {
  const database = await photoDatabase(t);
  const staff = randomUUID();
  await database.query("INSERT INTO editorial.staff_member (id, email, roles) VALUES ($1, 'reviewer@example.test', '{reviewer}')", [staff]);
  const store = postgresContributions(database);
  const moderation = postgresModeration(database);
  const validPhoto = await sharp({ create: { width: 50, height: 40, channels: 3, background: 'orange' } }).jpeg().toBuffer();
  async function submit(uploads: Buffer[]) {
    const record = {
      id: randomUUID(), requestDigest: randomUUID(), payloadDigest: 'a'.repeat(64),
      trackingDigest: 'b'.repeat(64), expiresAt: new Date('2027-03-01T00:00:00Z'),
      input: { type: 'photos' as const, placeId: randomUUID(), title: 'Example', source: '', description: '', permission: true as const },
      uploads,
    };
    await database.exec('SET ROLE places_intake');
    await store.save({ ...record, requestDigest: record.requestDigest.replaceAll('-', '').padEnd(64, '0') });
    await database.exec('RESET ROLE; SET ROLE places_editor');
    return record;
  }
  const decide = (id: string, decision: 'approve' | 'reject') =>
    moderation.decide(id, staff, { decision, revision: 1, reason: 'Synthetic review', requestId: randomUUID() });

  const pending = await submit([validPhoto]);
  assert.equal(await decide(pending.id, 'approve'), 'photos-not-ready');
  await database.exec('RESET ROLE; SET ROLE places_intake');
  const lease = randomUUID();
  const claimed = await database.query<{ id: string }>(
    'SELECT id FROM editorial.claim_contribution_photo_upload($1)', [lease]);
  assert.equal(claimed.rows[0]?.id, pending.id);
  await database.exec('RESET ROLE; SET ROLE places_editor');
  assert.equal(await decide(pending.id, 'reject'), 'accepted');
  await database.exec('RESET ROLE; SET ROLE places_intake');
  const stale = await database.query<{ finished: boolean }>(
    'SELECT editorial.finish_contribution_photo_upload($1,$2,$3) AS finished', [pending.id, lease, '[]']);
  assert.equal(stale.rows[0]?.finished, false);
  const deferred = await database.query<{ deferred: boolean }>(
    'SELECT editorial.defer_contribution_photo_upload($1,$2) AS deferred', [pending.id, lease]);
  assert.equal(deferred.rows[0]?.deferred, false);
  assert.equal(await processNextPhotoUpload(database), false);

  const corrupt = await submit([Buffer.from([0xff, 0xd8, 0xff, 0x00])]);
  await database.exec('RESET ROLE; SET ROLE places_intake');
  assert.equal(await processNextPhotoUpload(database), true);
  assert.deepEqual(await store.status(corrupt.id, corrupt.trackingDigest, new Date('2027-01-01')), {
    status: 'pending', photoStatus: 'failed',
  });
  await database.exec('RESET ROLE; SET ROLE places_editor');
  assert.equal(await decide(corrupt.id, 'approve'), 'photos-not-ready');
  assert.equal(await decide(corrupt.id, 'reject'), 'accepted');

  const approved = await submit([validPhoto]);
  await database.exec('RESET ROLE; SET ROLE places_intake');
  assert.equal(await processNextPhotoUpload(database), true);
  await database.exec('RESET ROLE; SET ROLE places_editor');
  const queued = async () => (await database.query(
    'SELECT DISTINCT contribution_id FROM editorial.photo_transfer')).rows;
  assert.deepEqual(await queued(), []);
  assert.equal(await decide(approved.id, 'approve'), 'accepted');
  assert.deepEqual(await queued(), [{ contribution_id: approved.id }]);

  const processed = await submit([validPhoto]);
  await database.exec('RESET ROLE; SET ROLE places_intake');
  assert.equal(await processNextPhotoUpload(database), true);
  await database.exec('RESET ROLE; SET ROLE places_editor');
  assert.ok(await moderation.photo(processed.id, 1));
  assert.equal(await decide(processed.id, 'reject'), 'accepted');
  assert.equal(await moderation.photo(processed.id, 1), undefined);
  await database.exec('RESET ROLE');
  assert.equal((await database.query('SELECT count(*)::int AS count FROM editorial.contribution_photo_upload')).rows[0]?.count, 0);
});

test('a deleted POI category produces an actionable conflict during moderation', async () => {
  const moderation = postgresModeration({async query(){
    throw Object.assign(new Error('missing category'),{code:'23503',constraint:'point_of_interest_primary_category_code_fkey'});
  }});
  assert.equal(await moderation.decide(randomUUID(),randomUUID(),{
    decision:'approve',revision:1,reason:'',requestId:randomUUID()
  }),'category-missing');
});

test('temporary processor saturation preserves the original and does not spend an attempt', async t => {
  const database = await photoDatabase(t);
  const photo = await sharp({ create: { width: 20, height: 10, channels: 3, background: 'orange' } }).jpeg().toBuffer();
  const record: ContributionRecord = {
    id: randomUUID(), requestDigest: 'a'.repeat(64), payloadDigest: 'b'.repeat(64),
    trackingDigest: 'c'.repeat(64), expiresAt: new Date('2027-03-01T00:00:00Z'),
    input: { type: 'photos', placeId: randomUUID(), title: 'Example', description: '', source: '', permission: true },
    uploads: [photo],
  };
  const store = postgresContributions(database);
  await database.exec('SET ROLE places_intake');
  await store.save(record);
  const busy = async () => { throw new PhotoProcessorBusy(); };
  for (let i = 0; i < 4; i++) {
    assert.equal(await processNextPhotoUpload(database, busy), false);
    await database.exec('RESET ROLE');
    const { rows: [job] } = await database.query<{ attempts: number; lease: string | null; files: string[]; deferred: boolean }>(
      'SELECT attempts, lease, files, available_at > now() AS deferred FROM editorial.contribution_photo_upload WHERE contribution_id = $1', [record.id]);
    assert.deepEqual(job, { attempts: 0, lease: null, files: [photo.toString('base64')], deferred: true });
    await database.query("UPDATE editorial.contribution_photo_upload SET available_at = now() WHERE contribution_id = $1", [record.id]);
    await database.exec('SET ROLE places_intake');
  }
  assert.equal(await processNextPhotoUpload(database), true);
  assert.deepEqual(await store.status(record.id, record.trackingDigest, new Date('2027-01-01')), { status: 'pending' });
});
